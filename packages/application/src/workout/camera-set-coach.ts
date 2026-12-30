import {
    FormCoach,
    type CoachMoment,
    type FormCue,
    type ScheduledCue,
    type SetReview,
    type VoiceCue,
    type VoiceCuePlanner,
} from '@yo/coach'
import type { ExerciseId, MotionTemplate } from '@yo/domain'
import {
    CameraSetTracker,
    FormMonitor,
    FramingMonitor,
    InferenceRateMonitor,
    SetCalibrator,
    formProfileFor,
    type CameraSetOptions,
    type FormProfile,
    type FramingIssue,
    type MovementLevel,
    type PoseFrame,
    type Posture,
    type TemplateDraft,
    type TrackerEvent,
} from '@yo/motion'
import type { PoseSourceStatus } from '../ports/pose'

/** Where a camera set stands, from the moment its camera opens. */
export type CameraStage =
    /** The camera is opening. */
    | 'starting'
    /** It stopped and is being restarted; the count is kept. */
    | 'recovering'
    /** The system has the camera (a call, the background). */
    | 'suspended'
    /** The body is not well in the picture yet: `issue` says what to do. */
    | 'framing'
    /** Well placed: standing still starts the countdown. */
    | 'hold'
    | 'countdown'
    /** The first set of an exercise: watching the user's own movement. */
    | 'learning'
    | 'active'
    /** The user left the picture in the middle of the set. */
    | 'lost'
    /** The camera was given up on: taps count. */
    | 'tapping'

export interface CoachMessage {
    readonly kind: 'correct' | 'fixed'
    readonly cue: FormCue
    readonly at: number
}

/** What the run screen shows around the count. Changes a few times per set. */
export interface CameraCoachView {
    readonly stage: CameraStage
    readonly posture: Posture
    readonly issue?: FramingIssue
    /** End of the hands-free countdown. */
    readonly startsAt?: number
    /** Progress of learning the movement. */
    readonly learning?: { readonly seen: number; readonly target: number }
    /** A first repetition was seen; the second one confirms it. */
    readonly pendingRep: boolean
    readonly message?: CoachMessage
}

/** What the skeleton and the depth gauge draw. Read once per camera frame. */
export interface LiveCoaching {
    readonly level: MovementLevel | null
    readonly depthDirection: FormProfile['depthDirection']
    /** Joints to highlight, with the direction to move them in (`null` = no arrow). */
    readonly fault: {
        readonly joints: readonly number[]
        readonly direction: 'up' | 'down' | null
    } | null
}

/** What one frame, status change or tick leads to. */
export interface CoachStep {
    readonly events: readonly TrackerEvent[]
    readonly cues: readonly VoiceCue[]
    /** "3, 2, 1" to schedule, or `null` to cancel it. */
    readonly countdown?: readonly ScheduledCue[] | null
    /** The user's own movement was learned: save it. */
    readonly learned?: TemplateDraft
    /** The screen has something new to show. */
    readonly changed: boolean
}

export interface CameraSetCoachInput {
    readonly exerciseId: ExerciseId
    readonly template: MotionTemplate
    readonly target: number
    readonly planner: VoiceCuePlanner
    readonly rateMonitor: InferenceRateMonitor
    readonly camera: Partial<CameraSetOptions>
    /** Rehabilitation or a sore area: never push for more range. */
    readonly gentle: boolean
}

/** A correction stays readable this long. */
export const COACH_MESSAGE_MS = 3500
/** The same setup instruction is spoken again after this long. */
const SETUP_REPEAT_MS = 7000
/** A picture that never becomes perfect must not keep the user from training. */
const FRAMING_PATIENCE_MS = 12_000
/** "좋아요. 그대로 계세요." takes this long to say; the countdown starts after it. */
const HOLD_SPEECH_MS = 1800
const RECOVERING_REPEAT_MS = 15_000

/** Framing problems that make the movement itself unreadable. */
const BLOCKING: ReadonlySet<FramingIssue> = new Set([
    'noPerson',
    'tooClose',
    'feetOut',
])

/**
 * The coach of one camera set: gets the user into the picture, starts the set without a
 * touch, learns a movement it has not seen before, watches the form, and says one thing at
 * a time. Counting stays with `CameraSetTracker`; this decides what the count means for
 * the user right now. Deterministic: time comes from the frames and the caller.
 */
export class CameraSetCoach {
    private tracker: CameraSetTracker
    private learner: SetCalibrator | undefined
    /** Counts with the generic thresholds, only to show progress while learning. */
    private probe: CameraSetTracker | undefined
    private readonly profile: FormProfile
    private readonly framing: FramingMonitor
    private readonly form: FormMonitor
    private readonly coach: FormCoach
    private status: PoseSourceStatus | undefined
    private framesSeen = false
    private blockedSince: number | undefined
    private lastSetup: { issue: FramingIssue; at: number } | undefined
    private heldAt: number | undefined
    private recoveringSaidAt: number | undefined
    private lost = false
    private message: CoachMessage | undefined
    private frameAt = 0
    private shown = ''

    constructor(private readonly input: CameraSetCoachInput) {
        this.profile = formProfileFor(input.exerciseId)
        this.framing = new FramingMonitor(this.profile.posture)
        this.form = new FormMonitor(this.profile)
        this.coach = new FormCoach({ gentle: input.gentle })
        this.tracker = this.createTracker(input.template)
        if (input.template.isStarter()) this.startLearning()
    }

    /** The count and its corrections. */
    get counter(): CameraSetTracker {
        return this.tracker
    }

    get review(): SetReview {
        return this.coach.summary()
    }

    onFrame(frame: PoseFrame): CoachStep {
        const at = frame.timestampMs
        this.frameAt = at
        this.framesSeen = true
        const framing = this.framing.update(frame)
        if (this.tracker.isTapCounting)
            return this.step(this.tracker.ingest(frame), [])

        const cues: VoiceCue[] = []
        const running = this.tracker.isActive
        const blocked =
            !running &&
            this.isBlocked(framing.issue, at) &&
            !this.hasStartedReps()
        if (!running) cues.push(...this.setupCues(framing.issue, at))

        if (blocked) {
            // What the user did while getting into place is not a movement to learn from.
            if (this.learner && this.learner.seen === 0) this.startLearning()
            this.form.reset()
            const wasCounting = this.tracker.startsAt !== undefined
            const events = this.tracker.observeRate(frame)
            if (wasCounting) this.tracker.cancelCountdown()
            return this.step(
                events,
                cues,
                wasCounting ? { countdown: null } : {}
            )
        }
        return this.learner
            ? this.learn(this.learner, frame, cues)
            : this.count(frame, cues)
    }

    onStatus(status: PoseSourceStatus, now: number): CoachStep {
        const before = this.status
        this.status = status
        const cues: VoiceCue[] = []
        if (status === 'failed') {
            if (!this.tracker.isTapCounting) {
                this.tracker.abandon()
                cues.push(this.input.planner.cameraFallback())
            }
        } else if (status !== 'streaming') {
            this.input.rateMonitor.pause()
            this.form.reset()
        }
        if (
            status === 'recovering' &&
            before !== 'recovering' &&
            this.framesSeen &&
            now - (this.recoveringSaidAt ?? Number.NEGATIVE_INFINITY) >=
                RECOVERING_REPEAT_MS
        ) {
            this.recoveringSaidAt = now
            cues.push(this.say('recovering'))
        }
        return this.step([], cues)
    }

    tick(now: number): CoachStep {
        // A camera that is known to be off or restarting is not a slow one.
        const judged =
            this.status === undefined ||
            this.status === 'starting' ||
            this.status === 'streaming'
        return this.step(judged ? this.tracker.tick(now) : [], [])
    }

    /** The user asked for the camera again after it was given up on. */
    revive(now: number): void {
        this.status = undefined
        this.framesSeen = false
        this.lost = false
        this.form.reset()
        const counted = this.tracker.count
        this.tracker.revive()
        if (counted > 0) this.tracker.start(now)
    }

    view(now: number): CameraCoachView {
        const stage = this.stage()
        const { issue } = this.framing.current
        const startsAt = this.tracker.startsAt
        return {
            stage,
            posture: this.profile.posture,
            ...((stage === 'framing' || stage === 'lost') && issue
                ? { issue }
                : {}),
            ...(stage === 'countdown' && startsAt !== undefined
                ? { startsAt }
                : {}),
            ...(this.learner
                ? {
                      learning: {
                          seen: this.seenReps(this.learner),
                          target: this.learner.target,
                      },
                  }
                : {}),
            pendingRep: this.tracker.hasPendingRep && this.tracker.count === 0,
            ...(this.message && now - this.message.at < COACH_MESSAGE_MS
                ? { message: this.message }
                : {}),
        }
    }

    live(): LiveCoaching {
        const correcting =
            this.message?.kind === 'correct' &&
            this.frameAt - this.message.at < COACH_MESSAGE_MS
                ? this.message.cue
                : undefined
        const fault = this.form.live
        const { profile } = this
        return {
            level: this.learner
                ? (this.probe?.level ?? null)
                : this.tracker.level,
            depthDirection: profile.depthDirection,
            fault: fault
                ? { joints: fault.joints, direction: 'up' }
                : correcting === 'depth' && profile.depthJoints.length > 0
                  ? {
                        joints: profile.depthJoints,
                        direction: profile.depthDirection,
                    }
                  : null,
        }
    }

    private stage(): CameraStage {
        if (this.tracker.isTapCounting) return 'tapping'
        if (this.status === 'recovering') return 'recovering'
        if (this.status === 'suspended') return 'suspended'
        if (!this.framesSeen) return 'starting'
        if (this.tracker.isActive || this.tracker.isStopped)
            return this.lost ? 'lost' : 'active'
        if (this.tracker.startsAt !== undefined) return 'countdown'
        if (this.framing.current.issue !== null) {
            // Mid-way through learning, walking off is "lost", not "get ready".
            return this.learner && this.seenReps(this.learner) > 0
                ? 'lost'
                : 'framing'
        }
        return this.learner ? 'learning' : 'hold'
    }

    private isBlocked(issue: FramingIssue | null, at: number): boolean {
        if (issue === null || !BLOCKING.has(issue)) {
            this.blockedSince = undefined
            return false
        }
        if (issue === 'noPerson') this.blockedSince = undefined
        else this.blockedSince ??= at
        return (
            this.blockedSince === undefined ||
            at - this.blockedSince < FRAMING_PATIENCE_MS
        )
    }

    /** Repetitions already under way are not thrown away for a cut foot. */
    private hasStartedReps(): boolean {
        return this.learner !== undefined && this.learner.seen > 0
    }

    private setupCues(issue: FramingIssue | null, at: number): VoiceCue[] {
        const { planner } = this.input
        if (issue !== null) {
            this.heldAt = undefined
            const { lastSetup } = this
            if (
                lastSetup &&
                at - lastSetup.at < SETUP_REPEAT_MS &&
                (lastSetup.issue === issue || at - lastSetup.at < 2500)
            )
                return []
            this.lastSetup = { issue, at }
            return [planner.setup(issue)]
        }
        if (this.heldAt !== undefined) return []
        this.heldAt = at
        this.lastSetup = undefined
        return [this.say(this.learner ? 'learn' : 'hold')]
    }

    private learn(
        learner: SetCalibrator,
        frame: PoseFrame,
        cues: VoiceCue[]
    ): CoachStep {
        const events = [...this.tracker.observeRate(frame)]
        this.probe?.ingest(frame)
        const draft = learner.observe(frame)
        if (!draft) return this.step(events, cues)
        this.learner = undefined
        this.probe = undefined
        this.tracker = this.createTracker(draft)
        const replayed = this.tracker.replay(learner.frames, learner.target)
        this.form.reset()
        // The count is announced once, not once per repetition already done.
        const started = replayed.filter((e) => e.type === 'started')
        return this.step(
            [...events, ...started],
            [...cues, this.say('learned')],
            { learned: draft }
        )
    }

    private count(frame: PoseFrame, cues: VoiceCue[]): CoachStep {
        const at = frame.timestampMs
        const events = this.tracker.ingest(frame)
        let countdown: readonly ScheduledCue[] | null | undefined
        for (const event of events) {
            if (event.type === 'ready') {
                const from = (this.heldAt ?? at) + HOLD_SPEECH_MS
                countdown = this.input.planner
                    .handsFreeCountdown(event.startsAt)
                    .filter((c) => c.at >= from)
            }
            if (event.type === 'countdownCancelled') countdown = null
            // A movement that did not count is never dropped silently.
            if (
                event.type === 'rejected' &&
                event.reason === 'outOfFrame' &&
                !this.lost
            )
                cues.push(this.input.planner.outOfFrame())
            if (event.type === 'status' && this.tracker.isActive) {
                if (event.status === 'outOfFrame') {
                    this.lost = true
                    this.form.reset()
                    cues.push(this.say('lost'))
                } else if (event.status === 'tracking' && this.lost) {
                    this.lost = false
                    cues.push(this.say('back'))
                }
            }
        }
        const review = this.form.observe(
            frame,
            this.lost ? null : this.tracker.level
        )
        if (review && (this.tracker.isActive || this.tracker.hasPendingRep)) {
            const reaction = this.coach.review(review)
            if (reaction) {
                this.message = { ...reaction, at }
                cues.push(
                    reaction.kind === 'fixed'
                        ? this.say('fixed')
                        : this.input.planner.form(
                              reaction.cue,
                              this.input.exerciseId
                          )
                )
            }
        }
        return this.step(
            events,
            cues,
            countdown === undefined ? {} : { countdown }
        )
    }

    private step(
        events: readonly TrackerEvent[],
        cues: readonly VoiceCue[],
        extra: Pick<CoachStep, 'countdown' | 'learned'> = {}
    ): CoachStep {
        // Only what the screen shows decides whether it is told: 24 frames a second
        // would otherwise mean 24 renders.
        const shown = JSON.stringify([
            this.view(this.frameAt),
            this.tracker.count,
        ])
        const changed = shown !== this.shown
        this.shown = shown
        return { events, cues, changed, ...extra }
    }

    private startLearning(): void {
        const { template } = this.input
        this.learner = new SetCalibrator(template, {
            reps: Math.min(5, Math.max(3, this.input.target || 5)),
        })
        this.probe = new CameraSetTracker(
            template,
            undefined,
            {},
            {
                rateMonitor: new InferenceRateMonitor(),
            }
        )
    }

    private seenReps(learner: SetCalibrator): number {
        const probed =
            this.probe && !this.probe.isTapCounting ? this.probe.count : 0
        return Math.min(learner.target, Math.max(learner.seen, probed))
    }

    private createTracker(
        spec: MotionTemplate | TemplateDraft
    ): CameraSetTracker {
        return new CameraSetTracker(
            spec,
            this.input.target,
            this.input.camera,
            { rateMonitor: this.input.rateMonitor }
        )
    }

    private say(moment: CoachMoment): VoiceCue {
        return this.input.planner.moment(moment)
    }
}
