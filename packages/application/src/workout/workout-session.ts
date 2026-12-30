import {
    KoreanCueCatalog,
    LockScreenProjection,
    PHASE_END_ID_PREFIX,
    PhaseEndSchedule,
    VoiceCuePlanner,
    WorkoutProgram,
    WorkoutRunner,
    type CueCatalog,
    type Cursor,
    type ProgramItem,
    type RunnerError,
    type RunnerEvent,
    type SetOutcome,
    type VoiceCue,
    type VoicePlanOptions,
} from '@yo/coach'
import {
    ReadinessChecks,
    Result,
    Session,
    SetLogs,
    type Clock,
    type DomainError,
    type ExerciseId,
    type IdGenerator,
    type MotionTemplate,
    type SessionId,
    type UserProfile,
    type Weekday,
} from '@yo/domain'
import {
    InferenceRateMonitor,
    type CameraSetOptions,
    type PoseFrame,
    type RejectionReason,
    type TemplateDraft,
    type TrackerEvent,
} from '@yo/motion'
import {
    setExerciseWeekdays,
    type SetExerciseWeekdaysInput,
} from '../exercises/exercise-weekdays'
import type { AudioCuePlayer } from '../ports/audio'
import type { KeepAwake } from '../ports/keep-awake'
import type { LiveActivity } from '../ports/live-activity'
import type { NotificationScheduler } from '../ports/notifications'
import type { PoseSource, PoseSourceStatus } from '../ports/pose'
import type { Repositories, UnitOfWork } from '../ports/repositories'
import { ApplicationError, AppErrors } from '../shared/errors'
import { SessionProgramComposer } from '../shared/session-program'
import { SettingKeys } from '../shared/setting-keys'
import { storeTemplate } from '../enrollment/store-template'
import type { Outcome } from '../shared/use-case'
import {
    moveWorkoutDate,
    type MoveWorkoutDateInput,
} from '../today/move-workout-date'
import {
    setTodayExercise,
    type SetTodayExerciseInput,
} from '../today/today-exercises'
import {
    WorkoutJournals,
    type JournalCommand,
    type JournalItem,
    type WorkoutJournal,
} from './workout-journal'
import {
    CameraSetCoach,
    type CoachStep,
    type LiveCoaching,
} from './camera-set-coach'
import { SetProgresses, type SetProgress } from './set-progress'
import type {
    WorkoutChange,
    WorkoutSetReview,
    WorkoutView,
} from './workout-view'

export interface StartWorkoutRequest {
    readonly cameraAvailable: boolean
    /** The three readiness taps, when answered (stored with the session). */
    readonly readiness?: {
        readonly sleep: number
        readonly fatigue: number
        readonly pain: number
    }
    readonly minimal?: boolean
    /** Train another weekday of this week's plan. */
    readonly planDay?: Weekday
}

export interface WorkoutDeps {
    readonly repos: Pick<
        Repositories,
        | 'plans'
        | 'setPieces'
        | 'exercises'
        | 'templates'
        | 'sessions'
        | 'profile'
        | 'settings'
    >
    readonly uow: UnitOfWork
    readonly clock: Clock
    readonly ids: IdGenerator
    readonly audio: AudioCuePlayer
    readonly notifications: NotificationScheduler
    readonly liveActivity: LiveActivity
    readonly keepAwake: KeepAwake
    readonly pose: PoseSource
}

export interface WorkoutOptions {
    /** "준비 3초". */
    readonly prepareMs: number
    readonly catalog: CueCatalog
    readonly voice: Partial<VoicePlanOptions>
    readonly camera: Partial<CameraSetOptions>
}

const DEFAULT_OPTIONS: WorkoutOptions = {
    prepareMs: 3000,
    catalog: new KoreanCueCatalog(),
    voice: {},
    camera: {},
}

export const KEEP_AWAKE_TAG = 'yo.workout'

/** How long a rep the camera did not count stays in the view ("맞으면 +1"). */
export const REJECTION_NOTICE_MS = 4000

interface CameraSet {
    readonly cursor: Cursor
    readonly exerciseId: ExerciseId
    readonly coach: CameraSetCoach
    readonly target: number
    /** The last movement the camera did not count in this set (P8). */
    rejected:
        | { readonly reason: RejectionReason; readonly at: number }
        | undefined
}

interface ManualSet {
    readonly cursor: Cursor
    count: number
    corrections: number
}

interface Active {
    session: Session
    journal: WorkoutJournal
    readonly runner: WorkoutRunner
    readonly planner: VoiceCuePlanner
    /** Starts from the 설정 preference; the run screens toggle it (`setVoice`). */
    voice: boolean
    /** The user chose taps for this workout's camera sets (`countByHand`). */
    handCounting: boolean
    readonly usesCamera: boolean
    readonly trialRequired: readonly ExerciseId[]
    readonly templates: Map<ExerciseId, MotionTemplate>
    /** Shared by every camera set, so a slow phone is not re-learnt in each one. */
    readonly rateMonitor: InferenceRateMonitor
    /** Rehabilitation or a sore area: the coach never pushes for more range. */
    readonly gentle: boolean
    /** Sets in which the camera was given another chance after a fallback. */
    cameraRetries: number
    /** How the last camera set went, shown in the rest after it. */
    lastReview: WorkoutSetReview | undefined
    camera: CameraSet | undefined
    manual: ManualSet | undefined
    poseRunning: boolean
    liveStarted: boolean
    finished?: Extract<RunnerEvent, { type: 'finished' }>
}

/**
 * After a fallback the camera is tried again in this many later sets. A phone that is too
 * slow stays with taps after that; the user can still ask for the camera (`retryCamera`).
 */
const MAX_CAMERA_RETRIES = 2

const sameCursor = (a: Cursor, b: Cursor) =>
    a.item === b.item && a.set === b.set

/**
 * The running workout (spec "운동 실행"): a stateful application service around the
 * deterministic `WorkoutRunner`, with the user's side effects wired in.
 *
 * - **Wall clock (invariant 6).** Remaining time is always deadline − now; `tick` and
 *   every command catch up first, so whole timed sets that elapsed while the phone was
 *   locked are logged automatically.
 * - **Crash-safe.** After every set (and every pause, resume, skip and end) the session
 *   and the command journal are written in one transaction. After an app restart
 *   `resumeUnfinished` replays the journal and catches up to now.
 * - **Never touched (P1).** Voice cues are scheduled ahead, set-end notifications and
 *   the Live Activity are re-planned after every change, and camera sets start and stop
 *   by themselves (`CameraSetTracker`).
 * - **Safety.** Readiness lowers today's dose (never the goal). A generic starter template
 *   never counts reps: the first camera set of an exercise learns the user's own movement
 *   and counts with that (`CameraSetCoach`).
 *
 * All operations are serialized, so frames, ticks and taps cannot interleave writes.
 */
export class WorkoutSessionService {
    private readonly options: WorkoutOptions
    private readonly composer: SessionProgramComposer
    private readonly projection = new LockScreenProjection()
    private readonly schedule = new PhaseEndSchedule()
    private readonly listeners = new Set<(change: WorkoutChange) => void>()
    private active: Active | undefined
    private queue: Promise<unknown> = Promise.resolve()

    constructor(
        private readonly deps: WorkoutDeps,
        options: Partial<WorkoutOptions> = {}
    ) {
        this.options = { ...DEFAULT_OPTIONS, ...options }
        this.composer = new SessionProgramComposer(deps.repos)
    }

    /** Called after every change; returns the unsubscribe function. */
    subscribe(listener: (change: WorkoutChange) => void): () => void {
        this.listeners.add(listener)
        return () => this.listeners.delete(listener)
    }

    /** The current state, or `undefined` when no workout was started or resumed. */
    view(): WorkoutView | undefined {
        return this.active
            ? this.render(this.active, this.deps.clock.now())
            : undefined
    }

    // ── Starting and resuming ──────────────────────────────────────────────

    start(request: StartWorkoutRequest): Outcome<WorkoutView> {
        return this.serial(() => this.startNow(request))
    }

    /** Share the command queue with start so a date and its session cannot race. */
    moveWorkoutDate(input: MoveWorkoutDateInput): Outcome<void> {
        return this.serial(() => moveWorkoutDate(this.deps, input))
    }

    setExerciseWeekdays(input: SetExerciseWeekdaysInput): Outcome<void> {
        return this.serial(() => setExerciseWeekdays(this.deps, input))
    }

    setTodayExercise(input: SetTodayExerciseInput): Outcome<void> {
        return this.serial(() => setTodayExercise(this.deps, input))
    }

    /**
     * After an app restart: rebuilds the interrupted workout from its journal and
     * catches up to the wall clock, logging every timed set that elapsed. Returns
     * `undefined` when there is nothing to resume; an unfinished session without a
     * usable journal is closed with the sets it has (nothing is lost).
     */
    resumeUnfinished(): Outcome<WorkoutView | undefined> {
        return this.serial(() => this.resumeNow())
    }

    /** Closes an interrupted workout without resuming it; its sets stay recorded. */
    discardUnfinished(): Outcome<SessionId | undefined> {
        return this.serial(async () => {
            if (this.active && !this.active.session.isFinished)
                return Result.err(running())
            const session = await this.deps.repos.sessions.unfinished()
            if (!session) return Result.ok(undefined)
            await this.close(session)
            return Result.ok(session.id)
        })
    }

    // ── Commands ───────────────────────────────────────────────────────────

    /** Applies elapsed time (call on a timer and when the app returns to the foreground). */
    tick(): Outcome<WorkoutView> {
        return this.serial(async () => {
            const a = this.active
            if (!a) return Result.err(notRunning())
            const now = this.deps.clock.now()
            const events = a.runner.advance(now)
            // The 10 Hz gate judges a running camera only: a pause (the camera is off)
            // must not look like a stalled camera.
            if (a.camera && a.runner.phase.kind === 'work')
                this.onCoachStep(a, a.camera, a.camera.coach.tick(now))
            if (events.length > 0) await this.apply(a, events, now, false)
            return Result.ok(this.render(a, now))
        })
    }

    /**
     * Ends the current camera or manual set ("완료"). `achieved` overrides the count
     * (the difference is recorded as corrections for camera sets).
     */
    completeSet(
        input: { readonly achieved?: number } = {}
    ): Outcome<WorkoutView> {
        return this.serial(async () => {
            const a = this.active
            if (!a) return Result.err(notRunning())
            const now = this.deps.clock.now()
            if (
                input.achieved !== undefined &&
                !(Number.isInteger(input.achieved) && input.achieved >= 0)
            )
                return Result.err(
                    new ApplicationError(
                        'workout.achieved',
                        'achieved must be a non-negative integer'
                    )
                )
            // Catch up first: the set may have ended while the phone was locked.
            const caughtUp = a.runner.advance(now)
            if (caughtUp.length > 0) await this.apply(a, caughtUp, now, false)
            const outcome =
                a.runner.phase.kind === 'work'
                    ? this.outcomeOf(a, now, input.achieved)
                    : undefined
            if (!outcome) return Result.err(notCounting())
            return this.command(a, now, (r) => r.completeSet(outcome, now), {
                type: 'completeSet',
                at: now,
                outcome,
            })
        })
    }

    /** +1 / −1 correction of the current count (big +/− buttons). */
    adjust(delta: 1 | -1): Outcome<WorkoutView> {
        return this.serial(async () => {
            const a = this.active
            if (!a) return Result.err(notRunning())
            const now = this.deps.clock.now()
            if (a.camera) {
                this.onTrackerEvents(
                    a,
                    a.camera,
                    a.camera.coach.counter.adjust(delta, now)
                )
            } else if (a.manual) {
                a.manual.count = Math.max(0, a.manual.count + delta)
                a.manual.corrections += 1
                this.checkpoint(a, now)
            } else {
                return Result.err(notCounting())
            }
            this.notify(a, now)
            return Result.ok(this.render(a, now))
        })
    }

    /** One rep counted by tapping (manual sets, or the camera fell back). */
    tap(): Outcome<WorkoutView> {
        return this.serial(async () => {
            const a = this.active
            if (!a) return Result.err(notRunning())
            const now = this.deps.clock.now()
            if (a.camera) {
                this.onTrackerEvents(
                    a,
                    a.camera,
                    a.camera.coach.counter.tap(now)
                )
                return Result.ok(this.render(a, now))
            }
            const manual = a.manual
            if (!manual) return Result.err(notCounting())
            manual.count += 1
            this.checkpoint(a, now)
            const target = this.targetReps(a, manual.cursor)
            if (a.voice)
                await this.deps.audio.playNow(
                    a.planner.forRep(manual.count, target)
                )
            if (target !== undefined && manual.count >= target) {
                const outcome: SetOutcome = {
                    achieved: manual.count,
                    countedBy: 'manual',
                    corrections: manual.corrections,
                }
                return this.command(
                    a,
                    now,
                    (r) => r.completeSet(outcome, now),
                    { type: 'completeSet', at: now, outcome }
                )
            }
            this.notify(a, now)
            return Result.ok(this.render(a, now))
        })
    }

    /**
     * The run screens' voice toggle (spec 타이머 실행 "음성 토글"). Off cancels every cue
     * already scheduled and keeps the coach quiet; on re-plans the cues still ahead in
     * the current phase (half, seconds left, 3-2-1). It applies to this workout only:
     * the 설정 preference stays the default for the next one.
     */
    setVoice(on: boolean): Outcome<WorkoutView> {
        return this.serial(async () => {
            const a = this.active
            if (!a) return Result.err(notRunning())
            const now = this.deps.clock.now()
            if (a.voice !== on) {
                a.voice = on
                a.journal = { ...a.journal, voice: on }
                if (!a.session.isFinished) await this.persist(a)
                await this.deps.audio.cancelScheduled()
                if (on && !a.session.isFinished) {
                    const phase = a.runner.phase
                    const cues =
                        phase.kind === 'prepare' ||
                        phase.kind === 'work' ||
                        phase.kind === 'rest'
                            ? a.planner.plan(
                                  [{ type: 'phase', phase, at: now }],
                                  now
                              )
                            : []
                    if (cues.length > 0) await this.deps.audio.schedule(cues)
                }
                this.notify(a, now)
            }
            return Result.ok(this.render(a, now))
        })
    }

    /**
     * Counts this workout's camera sets by tapping from now on (e.g. the user did not
     * grant camera access). The count of the set in progress is kept; its log records
     * `countedBy: 'manual'`.
     */
    countByHand(): Outcome<WorkoutView> {
        return this.serial(async () => {
            const a = this.active
            if (!a) return Result.err(notRunning())
            const now = this.deps.clock.now()
            if (!a.handCounting && !a.session.isFinished) {
                a.handCounting = true
                a.journal = { ...a.journal, handCounting: true }
                await this.persist(a)
                await this.syncCounting(a)
                this.checkpoint(a, now)
                this.notify(a, now)
            }
            return Result.ok(this.render(a, now))
        })
    }

    /**
     * Counts by camera again after it was given up on, or after the user had chosen taps.
     * The repetitions counted so far stay.
     */
    retryCamera(): Outcome<WorkoutView> {
        return this.serial(async () => {
            const a = this.active
            if (!a) return Result.err(notRunning())
            const now = this.deps.clock.now()
            if (a.session.isFinished) return Result.ok(this.render(a, now))
            a.rateMonitor.rearm()
            a.cameraRetries = 0
            this.deps.pose.retry?.()
            if (a.handCounting) {
                const { manual } = a
                a.handCounting = false
                a.journal = { ...a.journal, handCounting: false }
                await this.persist(a)
                await this.syncCounting(a)
                if (
                    manual &&
                    a.camera &&
                    sameCursor(manual.cursor, a.camera.cursor)
                )
                    for (let i = 0; i < manual.count; i++)
                        a.camera.coach.counter.tap(now)
            }
            a.camera?.coach.revive(now)
            this.notify(a, now)
            return Result.ok(this.render(a, now))
        })
    }

    /** What the skeleton and depth gauge draw now; read once per camera frame. */
    live(): LiveCoaching | undefined {
        const a = this.active
        return a?.camera && a.runner.phase.kind === 'work'
            ? a.camera.coach.live()
            : undefined
    }

    /** Skips the countdown or the rest, or ends a timed set early. */
    skip(): Outcome<WorkoutView> {
        return this.simple('skip', (r, now) => r.skip(now))
    }

    pause(): Outcome<WorkoutView> {
        return this.simple('pause', (r, now) => r.pause(now))
    }

    resume(): Outcome<WorkoutView> {
        return this.simple('resume', (r, now) => r.resume(now))
    }

    /** "끝내기": ends the workout early; completed sets stay recorded. */
    end(): Outcome<WorkoutView> {
        return this.simple('end', (r, now) => r.end(now))
    }

    // ── Internals ──────────────────────────────────────────────────────────

    private async startNow(
        request: StartWorkoutRequest
    ): Promise<Result<WorkoutView, DomainError>> {
        const { repos, clock, ids } = this.deps
        if (this.active && !this.active.session.isFinished)
            return Result.err(running())
        const profile = await repos.profile.get()
        if (!profile) return Result.err(AppErrors.notOnboarded())
        if (await repos.sessions.unfinished())
            return Result.err(
                new ApplicationError(
                    'workout.unfinished_exists',
                    'An interrupted workout must be resumed or discarded first'
                )
            )
        const readiness = request.readiness
            ? ReadinessChecks.parse(request.readiness)
            : undefined
        if (readiness && !readiness.ok) return Result.err(readiness.error)
        const today = clock.today()
        const composed = await this.composer.compose(today, {
            cameraAvailable: request.cameraAvailable,
            ...(readiness ? { readiness: readiness.value } : {}),
            ...(request.minimal ? { minimal: true } : {}),
            ...(request.planDay ? { planDay: request.planDay } : {}),
        })
        if (composed.items.length === 0)
            return Result.err(
                new ApplicationError(
                    'workout.nothing_today',
                    'Nothing is planned for this day'
                )
            )
        const program = WorkoutProgram.create(composed.items)
        if (!program.ok) return Result.err(program.error)
        const now = clock.now()
        const session = Session.start({
            id: ids.next<'Session'>('ses'),
            date: today,
            startedAt: now,
            ...(composed.plan ? { planId: composed.plan.id } : {}),
            ...(readiness ? { readiness: readiness.value } : {}),
            minimal: composed.minimal,
        })
        const journal: WorkoutJournal = {
            version: 1,
            sessionId: session.id,
            prepareMs: this.options.prepareMs,
            items: program.value.items.map(toJournalItem),
            commands: [{ type: 'start', at: now }],
        }
        const runner = new WorkoutRunner(program.value, {
            prepareMs: this.options.prepareMs,
        })
        const started = runner.start(now)
        if (!started.ok) return Result.err(started.error)
        const a = this.activate({
            session,
            journal,
            runner,
            voice: profile.voiceEnabled,
            gentle: isGentle(profile),
            trialRequired: composed.trialRequired,
            templates: await this.templatesFor(program.value.items),
        })
        await this.persist(a)
        if (a.usesCamera) await this.deps.keepAwake.activate(KEEP_AWAKE_TAG)
        await this.effects(a, started.value, now)
        return Result.ok(this.render(a, now))
    }

    private async resumeNow(): Promise<
        Result<WorkoutView | undefined, DomainError>
    > {
        const { repos, clock } = this.deps
        if (this.active && !this.active.session.isFinished)
            return Result.ok(this.render(this.active, clock.now()))
        const session = await repos.sessions.unfinished()
        if (!session) return Result.ok(undefined)
        const journal = WorkoutJournals.parse(
            await repos.settings.get(SettingKeys.workoutJournal)
        )
        const program =
            journal && journal.sessionId === session.id
                ? await this.rebuild(journal)
                : undefined
        if (!journal || !program) {
            await this.close(session)
            return Result.ok(undefined)
        }
        const runner = new WorkoutRunner(program, {
            prepareMs: journal.prepareMs,
        })
        for (const command of journal.commands) replay(runner, command)
        // The set in progress when the app was killed ends with the reps it had.
        const restored = this.restoreProgress(
            runner,
            journal,
            SetProgresses.parse(
                await repos.settings.get(SettingKeys.setProgress)
            ),
            session.id
        )
        const profile = await repos.profile.get()
        const a = this.activate({
            session,
            journal: restored.journal,
            runner,
            voice: journal.voice ?? profile?.voiceEnabled ?? true,
            gentle: profile ? isGentle(profile) : true,
            trialRequired: [],
            templates: await this.templatesFor(program.items),
        })
        a.handCounting = journal.handCounting ?? false
        const now = clock.now()
        const caughtUp = [...restored.events, ...runner.advance(now)]
        if (a.usesCamera && runner.phase.kind !== 'finished')
            await this.deps.keepAwake.activate(KEEP_AWAKE_TAG)
        // Re-announce the phase in progress so cues, notifications and the Live
        // Activity resume too (the previous process scheduled them).
        const phase = runner.phase
        const current: RunnerEvent[] =
            phase.kind === 'prepare' ||
            phase.kind === 'work' ||
            phase.kind === 'rest'
                ? [
                      { type: 'resumed', at: now },
                      { type: 'phase', phase, at: now },
                  ]
                : []
        await this.apply(a, caughtUp, now, restored.events.length > 0, [
            ...caughtUp,
            ...current,
        ])
        return Result.ok(this.render(a, now))
    }

    private restoreProgress(
        runner: WorkoutRunner,
        journal: WorkoutJournal,
        progress: SetProgress | undefined,
        sessionId: Session['id']
    ): { journal: WorkoutJournal; events: RunnerEvent[] } {
        if (!progress || progress.sessionId !== sessionId)
            return { journal, events: [] }
        const last = journal.commands.at(-1)?.at ?? progress.at
        const at = Math.max(progress.at, last)
        // Bring the runner to the moment the count last changed (timed phases such as
        // the countdown may have ended since the last command).
        const before = runner.advance(at)
        const phase = runner.phase
        const outcome = SetProgresses.outcome(progress)
        if (
            phase.kind === 'work' &&
            sameCursor(phase.cursor, progress.cursor)
        ) {
            const done = runner.completeSet(outcome, at)
            if (!done.ok) return { journal, events: before }
            return {
                journal: WorkoutJournals.append(journal, {
                    type: 'completeSet',
                    at,
                    outcome,
                }),
                events: [...before, ...done.value],
            }
        }
        // Killed while that set was paused (trial #4, A1): its reps are kept the same
        // way — the set ends with them at the pause, and the workout stays paused (in
        // the rest that follows) until the user resumes.
        if (
            phase.kind === 'paused' &&
            phase.previous.kind === 'work' &&
            sameCursor(phase.previous.cursor, progress.cursor)
        ) {
            const resumed = runner.resume(at)
            const done = resumed.ok ? runner.completeSet(outcome, at) : resumed
            if (!resumed.ok || !done.ok) return { journal, events: before }
            const next = runner.phase.kind
            const paused =
                next === 'prepare' || next === 'work' || next === 'rest'
                    ? runner.pause(at)
                    : undefined
            const commands: JournalCommand[] = [
                { type: 'resume', at },
                { type: 'completeSet', at, outcome },
                ...(paused?.ok ? [{ type: 'pause' as const, at }] : []),
            ]
            return {
                journal: commands.reduce(WorkoutJournals.append, journal),
                events: [
                    ...before,
                    ...resumed.value,
                    ...done.value,
                    ...(paused?.ok ? paused.value : []),
                ],
            }
        }
        return { journal, events: before }
    }

    private activate(input: {
        session: Session
        journal: WorkoutJournal
        runner: WorkoutRunner
        voice: boolean
        gentle: boolean
        trialRequired: readonly ExerciseId[]
        templates: Map<ExerciseId, MotionTemplate>
    }): Active {
        const program = input.runner.program
        const a: Active = {
            ...input,
            planner: new VoiceCuePlanner(
                this.options.catalog,
                program,
                this.options.voice
            ),
            usesCamera: program.items.some((i) => i.mode === 'camera'),
            rateMonitor: new InferenceRateMonitor(this.options.camera.rate),
            handCounting: false,
            cameraRetries: 0,
            lastReview: undefined,
            camera: undefined,
            manual: undefined,
            poseRunning: false,
            liveStarted: false,
        }
        this.active = a
        return a
    }

    private async templatesFor(
        items: readonly ProgramItem[]
    ): Promise<Map<ExerciseId, MotionTemplate>> {
        const out = new Map<ExerciseId, MotionTemplate>()
        for (const item of items) {
            const id = item.exercise.motionTemplateId
            if (item.mode !== 'camera' || !id) continue
            const template = await this.deps.repos.templates.get(id)
            if (template) out.set(item.exercise.id, template)
        }
        return out
    }

    /** The program as it was started; camera items without a template fall back to manual. */
    private async rebuild(
        journal: WorkoutJournal
    ): Promise<WorkoutProgram | undefined> {
        const { repos } = this.deps
        const items: ProgramItem[] = []
        for (const entry of journal.items) {
            const exercise = await repos.exercises.get(entry.exerciseId)
            const setPiece = await repos.setPieces.get(entry.setPieceId)
            if (!exercise || !setPiece) return undefined
            let mode = entry.mode
            if (mode === 'camera') {
                const template = exercise.motionTemplateId
                    ? await repos.templates.get(exercise.motionTemplateId)
                    : undefined
                if (!template) mode = 'manual'
            }
            items.push({
                exercise,
                setPiece,
                mode,
                dose: entry.dose,
                ...(entry.adjustment !== undefined
                    ? { adjustment: entry.adjustment }
                    : {}),
            })
        }
        const program = WorkoutProgram.create(items)
        return program.ok ? program.value : undefined
    }

    /** Finishes an interrupted session at its last recorded moment. */
    private async close(session: Session): Promise<void> {
        const endedAt = Math.max(
            session.startedAt,
            ...session.setLogs.map((l) => l.endedAt)
        )
        const closed = session.finish(endedAt).unwrap()
        await this.deps.uow.run(async (repos) => {
            await repos.sessions.save(closed)
            await repos.settings.delete(SettingKeys.setProgress)
            await repos.settings.delete(SettingKeys.workoutJournal)
        })
    }

    private simple(
        type: 'skip' | 'pause' | 'resume' | 'end',
        run: (
            runner: WorkoutRunner,
            now: number
        ) => Result<RunnerEvent[], RunnerError>
    ): Outcome<WorkoutView> {
        return this.serial(async () => {
            const a = this.active
            if (!a) return Result.err(notRunning())
            const now = this.deps.clock.now()
            return this.command(a, now, (r) => run(r, now), { type, at: now })
        })
    }

    private async command(
        a: Active,
        now: number,
        run: (runner: WorkoutRunner) => Result<RunnerEvent[], RunnerError>,
        journaled?: JournalCommand
    ): Promise<Result<WorkoutView, DomainError>> {
        const result = run(a.runner)
        if (!result.ok) return Result.err(result.error)
        if (journaled) a.journal = WorkoutJournals.append(a.journal, journaled)
        await this.apply(a, result.value, now, journaled !== undefined)
        return Result.ok(this.render(a, now))
    }

    /** Logs finished sets, persists (crash-safe), then re-plans every side effect. */
    private async apply(
        a: Active,
        events: readonly RunnerEvent[],
        now: number,
        journalChanged: boolean,
        cueEvents: readonly RunnerEvent[] = events
    ): Promise<void> {
        let session = a.session
        let changed = journalChanged
        let setEnded = false
        for (const event of events) {
            if (event.type === 'setCompleted') {
                setEnded = true
                const set = event.set
                const logged = session.setLogs.some(
                    (l) =>
                        l.setPieceId === set.setPieceId &&
                        l.setIndex === set.cursor.set
                )
                if (logged) continue
                const log = SetLogs.create({
                    sessionId: session.id,
                    exerciseId: set.exerciseId,
                    setPieceId: set.setPieceId,
                    setIndex: set.cursor.set,
                    achieved: set.achieved,
                    target: set.target,
                    targetType: set.targetType,
                    countedBy: set.countedBy,
                    corrections: set.corrections,
                    ...(set.range !== undefined ? { range: set.range } : {}),
                    ...(set.avgHz !== undefined ? { avgHz: set.avgHz } : {}),
                    ...(set.adjusted ? { adjusted: true } : {}),
                    startedAt: set.startedAt,
                    endedAt: set.endedAt,
                }).unwrap()
                session = session.recordSet(log).unwrap()
                changed = true
            }
            if (event.type === 'finished') {
                a.finished = event
                if (!session.isFinished) {
                    session = session.finish(event.at).unwrap()
                    changed = true
                }
            }
        }
        a.session = session
        if (changed) await this.persist(a, setEnded)
        await this.effects(a, cueEvents, now)
    }

    private async persist(a: Active, setEnded = false): Promise<void> {
        const { session, journal } = a
        await this.deps.uow.run(async (repos) => {
            await repos.sessions.save(session)
            // The set in progress was logged: its saved count is spent.
            if (setEnded || session.isFinished)
                await repos.settings.delete(SettingKeys.setProgress)
            if (session.isFinished)
                await repos.settings.delete(SettingKeys.workoutJournal)
            else
                await repos.settings.set(
                    SettingKeys.workoutJournal,
                    WorkoutJournals.serialize(journal)
                )
        })
    }

    private async effects(
        a: Active,
        events: readonly RunnerEvent[],
        now: number
    ): Promise<void> {
        const { audio, notifications, liveActivity, keepAwake } = this.deps
        const finished = a.session.isFinished
        if (events.length > 0) {
            if (a.voice) {
                await audio.cancelScheduled()
                const cues = a.planner.plan(events, now)
                if (cues.length > 0) await audio.schedule(cues)
            }
            await notifications.cancelByPrefix(PHASE_END_ID_PREFIX)
            if (!finished) {
                const planned = this.schedule.plan(a.runner, now)
                if (planned.length > 0) await notifications.schedule(planned)
            }
            const state = this.projection.project(a.runner, now)
            if (state) {
                if (!a.liveStarted) {
                    a.liveStarted = true
                    await liveActivity.start(state)
                    if (finished) await liveActivity.end(state)
                } else if (finished) await liveActivity.end(state)
                else await liveActivity.update(state)
            }
        }
        await this.syncCounting(a)
        if (finished && a.usesCamera) await keepAwake.deactivate(KEEP_AWAKE_TAG)
        this.notify(a, now)
    }

    /** Camera on only during camera work (thermal budget); one tracker or tally per set. */
    private async syncCounting(a: Active): Promise<void> {
        const phase = a.runner.phase
        const work =
            phase.kind === 'work'
                ? phase
                : phase.kind === 'paused' && phase.previous.kind === 'work'
                  ? phase.previous
                  : undefined
        const item = work ? a.runner.program.item(work.cursor.item) : undefined
        const cursor = work?.cursor
        // Counted by hand on the user's word: a camera item behaves as a manual one,
        // keeping what the camera had counted in this set.
        const mode =
            item?.mode === 'camera' && a.handCounting ? 'manual' : item?.mode
        if (mode === 'manual' && cursor && a.camera) {
            if (sameCursor(a.camera.cursor, cursor)) {
                const counted = a.camera.coach.counter.result()
                a.manual = {
                    cursor,
                    count: counted.achieved,
                    corrections: counted.corrections,
                }
            }
            a.camera = undefined
        }
        if (item && mode === 'camera' && cursor) {
            if (!a.camera || !sameCursor(a.camera.cursor, cursor)) {
                const template = a.templates.get(item.exercise.id)
                const target = this.targetReps(a, cursor) ?? 0
                if (
                    a.rateMonitor.currentLevel === 'fallback' &&
                    a.cameraRetries < MAX_CAMERA_RETRIES
                ) {
                    a.cameraRetries += 1
                    a.rateMonitor.rearm()
                    this.deps.pose.retry?.()
                }
                if (template)
                    a.camera = {
                        cursor,
                        exerciseId: item.exercise.id,
                        target,
                        rejected: undefined,
                        coach: new CameraSetCoach({
                            exerciseId: item.exercise.id,
                            template,
                            target,
                            planner: a.planner,
                            rateMonitor: a.rateMonitor,
                            camera: this.options.camera,
                            gentle: a.gentle,
                        }),
                    }
            }
        } else {
            a.camera = undefined
        }
        if (mode === 'manual' && cursor) {
            if (!a.manual || !sameCursor(a.manual.cursor, cursor))
                a.manual = { cursor, count: 0, corrections: 0 }
        } else {
            a.manual = undefined
        }
        const wantPose = a.camera !== undefined && phase.kind === 'work'
        if (wantPose && !a.poseRunning) {
            a.poseRunning = true
            // Inference was off (rest, pause): the gate measures from now (fallback stays).
            a.rateMonitor.reset()
            await this.deps.pose.start(this.onFrame, this.onPoseStatus)
        } else if (!wantPose && a.poseRunning) {
            a.poseRunning = false
            await this.deps.pose.stop()
        }
    }

    /** Frames arrive from the native module; counting is synchronous and cheap. */
    private readonly onFrame = (frame: PoseFrame): void => {
        const a = this.active
        const camera = a?.camera
        if (!a || !camera || a.runner.phase.kind !== 'work') return
        this.onCoachStep(a, camera, camera.coach.onFrame(frame))
    }

    private readonly onPoseStatus = (status: PoseSourceStatus): void => {
        const a = this.active
        const camera = a?.camera
        if (!a || !camera) return
        this.onCoachStep(
            a,
            camera,
            camera.coach.onStatus(status, this.deps.clock.now())
        )
    }

    private onCoachStep(a: Active, camera: CameraSet, step: CoachStep): void {
        if (step.learned) {
            const draft = step.learned
            this.background(
                this.serial(() => this.saveLearned(a, camera.exerciseId, draft))
            )
        }
        if (a.voice && step.countdown !== undefined) {
            const { countdown } = step
            this.background(
                countdown === null
                    ? this.deps.audio.cancelScheduled()
                    : this.deps.audio.schedule(countdown)
            )
        }
        if (step.events.length > 0 || step.cues.length > 0)
            this.onTrackerEvents(a, camera, step.events, step.cues)
        else if (step.changed) this.notify(a, this.deps.clock.now())
    }

    /** Keeps the movement learned in the first set, so the next set counts at once. */
    private async saveLearned(
        a: Active,
        exerciseId: ExerciseId,
        draft: TemplateDraft
    ): Promise<void> {
        const stored = await this.deps.uow.run((repos) =>
            storeTemplate(repos, this.deps.ids, exerciseId, draft)
        )
        if (!stored.ok) throw stored.error
        a.templates.set(exerciseId, stored.value.template)
    }

    private onTrackerEvents(
        a: Active,
        camera: CameraSet,
        events: readonly TrackerEvent[],
        coaching: readonly VoiceCue[] = []
    ): void {
        if (events.length === 0 && coaching.length === 0) return
        const cues: VoiceCue[] = []
        let stopped = false
        for (const event of events) {
            if (event.type === 'rep' || event.type === 'adjusted')
                cues.push(...a.planner.forRep(event.count, camera.target))
            if (event.type === 'tapped')
                cues.push(...a.planner.forRep(event.count, camera.target))
            if (event.type === 'adjusted' && event.delta === 1)
                camera.rejected = undefined
            // A movement the camera did not count is never dropped silently (P8): the
            // screen offers +1, and "화면 안으로 들어와 주세요" when it was out of frame.
            // A lone, unconfirmed first rep is left out: it is most often noise while the
            // user stands still (M8), and a "+1" offer there would invite an invented rep.
            if (
                event.type === 'rejected' &&
                event.reason !== 'unconfirmed' &&
                camera.coach.counter.isActive &&
                !camera.coach.counter.isTapCounting
            )
                camera.rejected = { reason: event.reason, at: event.at }
            if (event.type === 'targetReached')
                cues.push(a.planner.targetReached())
            if (
                (event.type === 'rate' && event.to === 'fallback') ||
                event.type === 'unreliable'
            )
                cues.push(a.planner.cameraFallback())
            if (event.type === 'stopped') stopped = true
        }
        // The number first, then what to change: a coach counts, and then comments.
        cues.push(...coaching)
        if (a.voice && cues.length > 0)
            this.background(this.deps.audio.playNow(cues))
        if (
            !stopped &&
            events.some(
                (e) =>
                    e.type === 'rep' ||
                    e.type === 'adjusted' ||
                    e.type === 'tapped'
            )
        )
            this.checkpoint(a, this.deps.clock.now())
        if (stopped)
            this.background(
                this.serial(() => this.completeCameraSet(a, camera))
            )
        this.notify(a, this.deps.clock.now())
    }

    /** The camera stopped the set by itself (target reached or the user went idle). */
    private async completeCameraSet(
        a: Active,
        camera: CameraSet
    ): Promise<Result<WorkoutView, DomainError>> {
        const now = this.deps.clock.now()
        if (this.active !== a || a.camera !== camera)
            return Result.ok(this.render(a, now))
        const outcome = this.outcomeOf(a, now, undefined)
        if (!outcome) return Result.ok(this.render(a, now))
        return this.command(a, now, (r) => r.completeSet(outcome, now), {
            type: 'completeSet',
            at: now,
            outcome,
        })
    }

    /** What the current camera or manual set achieved; `undefined` for timer sets. */
    private outcomeOf(
        a: Active,
        now: number,
        override: number | undefined
    ): SetOutcome | undefined {
        if (a.camera) {
            const tracker = a.camera.coach.counter
            const review = a.camera.coach.review
            a.lastReview =
                review.reps > 0
                    ? { ...review, exerciseId: a.camera.exerciseId }
                    : undefined
            tracker.stop(now)
            const counted = tracker.result()
            const achieved = override ?? counted.achieved
            return {
                achieved,
                countedBy: counted.countedBy,
                corrections:
                    counted.corrections + Math.abs(achieved - counted.achieved),
                ...(counted.range !== undefined
                    ? { range: counted.range }
                    : {}),
                ...(counted.avgHz !== undefined
                    ? { avgHz: counted.avgHz }
                    : {}),
                ...(counted.startedAt !== undefined
                    ? { startedAt: counted.startedAt }
                    : {}),
            }
        }
        if (a.manual) {
            return {
                achieved: override ?? a.manual.count,
                countedBy: 'manual',
                corrections: a.manual.corrections,
            }
        }
        return undefined
    }

    private targetReps(a: Active, cursor: Cursor): number | undefined {
        const target = a.runner.program.item(cursor.item)?.dose.target
        return target?.type === 'reps' ? target.reps : undefined
    }

    private render(a: Active, now: number): WorkoutView {
        const snap = a.runner.snapshot(now)
        const item = snap.item
        const counting =
            a.camera && snap.cursor && sameCursor(a.camera.cursor, snap.cursor)
                ? a.camera
                : undefined
        const manual =
            a.manual && snap.cursor && sameCursor(a.manual.cursor, snap.cursor)
                ? a.manual
                : undefined
        const phase = a.runner.phase
        const timed =
            phase.kind === 'prepare' ||
            phase.kind === 'rest' ||
            (phase.kind === 'work' && phase.endsAt !== undefined)
                ? phase.endsAt
                : undefined
        return {
            sessionId: a.session.id,
            phase: snap.phase,
            ...(item
                ? {
                      exerciseId: item.exercise.id,
                      exerciseName: item.exercise.name,
                      mode: item.mode,
                      target: item.dose.target,
                      ...(item.adjustment !== undefined
                          ? { adjustment: item.adjustment }
                          : {}),
                  }
                : {}),
            ...(snap.setNumber !== undefined
                ? { setNumber: snap.setNumber }
                : {}),
            ...(snap.setsInItem !== undefined
                ? { setsInItem: snap.setsInItem }
                : {}),
            ...(timed !== undefined ? { endsAt: timed } : {}),
            ...(snap.remainingMs !== undefined
                ? { remainingMs: snap.remainingMs }
                : {}),
            ...(snap.progress !== undefined ? { progress: snap.progress } : {}),
            ...(counting
                ? {
                      count: counting.coach.counter.count,
                      tracking: counting.coach.counter.trackingStatus,
                      rateLevel: counting.coach.counter.rateLevel,
                      tapCounting: counting.coach.counter.isTapCounting,
                      camera: counting.coach.view(now),
                      ...(counting.rejected &&
                      now - counting.rejected.at < REJECTION_NOTICE_MS &&
                      !counting.coach.counter.isTapCounting
                          ? { rejected: counting.rejected }
                          : {}),
                  }
                : {}),
            ...(manual ? { count: manual.count } : {}),
            ...(manual && item?.mode === 'camera' ? { tapCounting: true } : {}),
            cameraOpen:
                item?.mode === 'camera' &&
                !a.handCounting &&
                snap.phase !== 'paused' &&
                snap.phase !== 'finished',
            ...(snap.phase === 'rest' && a.lastReview
                ? { review: a.lastReview }
                : {}),
            voice: a.voice,
            completedSets: snap.completedSets,
            plannedSets: snap.plannedSets,
            minimal: a.session.minimal,
            trialRequired: a.trialRequired,
            ...(a.finished
                ? {
                      finished: {
                          reason: a.finished.reason,
                          completedSets: a.finished.completedSets,
                          metSets: a.finished.metSets,
                          plannedSets: a.finished.plannedSets,
                      },
                  }
                : {}),
        }
    }

    private notify(a: Active, now: number): void {
        if (this.listeners.size === 0) return
        const view = this.render(a, now)
        for (const listener of this.listeners) listener({ type: 'view', view })
    }

    /**
     * Saves the count of the set in progress (fire-and-forget; one row). A count
     * corrected back to zero clears the row, so a restart never logs a rep that the
     * user took back (trial #4, B1).
     */
    private checkpoint(a: Active, now: number): void {
        const progress = this.progressOf(a, now)
        if (!progress) {
            this.background(
                this.deps.repos.settings.delete(SettingKeys.setProgress)
            )
            return
        }
        this.background(
            this.deps.repos.settings.set(
                SettingKeys.setProgress,
                SetProgresses.serialize(progress)
            )
        )
    }

    private progressOf(a: Active, now: number): SetProgress | undefined {
        const base = { version: 1 as const, sessionId: a.session.id, at: now }
        if (a.camera) {
            const counted = a.camera.coach.counter.result()
            if (counted.achieved === 0) return undefined
            return {
                ...base,
                cursor: a.camera.cursor,
                achieved: counted.achieved,
                corrections: counted.corrections,
                countedBy: counted.countedBy,
                ...(counted.startedAt !== undefined
                    ? { startedAt: counted.startedAt }
                    : {}),
            }
        }
        if (a.manual && a.manual.count > 0)
            return {
                ...base,
                cursor: a.manual.cursor,
                achieved: a.manual.count,
                corrections: a.manual.corrections,
                countedBy: 'manual',
            }
        return undefined
    }

    private background(work: Promise<unknown>): void {
        work.catch((error: unknown) => {
            for (const listener of this.listeners)
                listener({ type: 'error', error })
        })
    }

    private serial<T>(work: () => Promise<T>): Promise<T> {
        const next = this.queue.then(work, work)
        this.queue = next.catch(() => undefined)
        return next
    }
}

/** Whoever trains for rehabilitation or names a sore area sets their own range. */
function isGentle(profile: UserProfile): boolean {
    return profile.goal === 'rehab' || profile.soreAreas.length > 0
}

function toJournalItem(item: ProgramItem): JournalItem {
    return {
        exerciseId: item.exercise.id,
        setPieceId: item.setPiece.id,
        mode: item.mode,
        dose: item.dose,
        ...(item.adjustment !== undefined
            ? { adjustment: item.adjustment }
            : {}),
    }
}

/** Re-applies one journaled command; the runner is deterministic, so state matches. */
function replay(runner: WorkoutRunner, command: JournalCommand): void {
    switch (command.type) {
        case 'start':
            runner.start(command.at)
            return
        case 'completeSet':
            runner.completeSet(command.outcome, command.at)
            return
        case 'skip':
            runner.skip(command.at)
            return
        case 'pause':
            runner.pause(command.at)
            return
        case 'resume':
            runner.resume(command.at)
            return
        case 'end':
            runner.end(command.at)
    }
}

function notRunning(): ApplicationError {
    return new ApplicationError('workout.not_running', 'No workout is running')
}

function notCounting(): ApplicationError {
    return new ApplicationError(
        'workout.not_counting',
        'No camera or manual set is being counted now'
    )
}

function running(): ApplicationError {
    return new ApplicationError(
        'workout.already_running',
        'A workout is already running'
    )
}
