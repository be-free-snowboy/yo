import type { WorkoutView } from '@yo/application'
import { COACH_LINES, SETUP_LINES, formLine } from '@yo/coach'
import type { Tone } from '@yo/ui'
import type { PoseIssue } from '../adapters/pose'
import { ko } from '../copy/ko'

export type ActivePhase = 'prepare' | 'work' | 'rest'

/** What the timer screen draws: a countdown ring (prepare, timed work, rest). */
export interface TimerModel {
    readonly kind: 'timer'
    readonly phase: ActivePhase
    readonly endsAt: number
    readonly durationMs: number
    readonly paused?: { readonly remainingMs: number }
    readonly title: string
    readonly caption: string
    readonly setLabel?: string
}

/** What the camera / tap-count screen draws: a huge count, the target, the status. */
export interface CounterModel {
    readonly kind: 'counter'
    readonly title: string
    readonly count: number
    readonly target?: number
    readonly setLabel?: string
    readonly status?: { readonly message: string; readonly tone: Tone }
    /** The pose camera runs now: mount the preview. */
    readonly cameraLive: boolean
    /** Taps count reps (manual set, starter needing its trial, or the camera fell back). */
    readonly tapToCount: boolean
    readonly paused: boolean
    /** The one thing the coach shows now, readable from two metres away. */
    readonly coach?: CoachBanner
    /** Feedback for a movement the camera just did not count (trial #5, P8). */
    readonly rejectedNotice?: string
}

export interface CoachBanner {
    readonly text: string
    /** `guide`: get ready. `correct`: change this. `good`: it worked. */
    readonly tone: 'guide' | 'correct' | 'good'
    /** End of the hands-free countdown: show the seconds instead of the count. */
    readonly startsAt?: number
}

export interface FinishedModel {
    readonly kind: 'finished'
    readonly sessionId: string
}

export type WorkoutModel = TimerModel | CounterModel | FinishedModel

/**
 * Maps the application's `WorkoutView` to what the run screens draw. `lastActive` is the
 * phase before a pause (the view only says "paused"), kept by the screen. `cameraIssue`
 * is why the pose camera cannot deliver, if known: a set counted by taps says that
 * instead of the generic "카메라 카운트가 불안정해요" (trial #5, P9).
 */
export function toWorkoutModel(
    view: WorkoutView,
    lastActive: ActivePhase | undefined,
    cameraIssue: PoseIssue | null = null
): WorkoutModel {
    if (view.phase === 'finished' || view.finished)
        return { kind: 'finished', sessionId: view.sessionId }
    const paused = view.phase === 'paused'
    const phase: ActivePhase | undefined =
        view.phase === 'prepare' ||
        view.phase === 'work' ||
        view.phase === 'rest'
            ? view.phase
            : lastActive
    const title = view.exerciseName ?? ''
    const setLabel =
        view.setNumber !== undefined && view.setsInItem !== undefined
            ? ko.workout.set(view.setNumber, view.setsInItem)
            : undefined
    const counting =
        phase === 'work' && (view.mode === 'camera' || view.mode === 'manual')
    if (!counting && phase !== undefined && view.remainingMs !== undefined) {
        const remaining = view.remainingMs
        const durationMs =
            view.progress !== undefined && view.progress < 1
                ? Math.round(remaining / (1 - view.progress))
                : Math.max(remaining, 1)
        return {
            kind: 'timer',
            phase,
            endsAt: view.endsAt ?? 0,
            durationMs: Math.max(durationMs, 1),
            ...(paused ? { paused: { remainingMs: remaining } } : {}),
            title,
            caption: timerCaption(view, phase),
            ...(setLabel !== undefined ? { setLabel } : {}),
        }
    }
    const target = view.target?.type === 'reps' ? view.target.reps : undefined
    const tapToCount = view.mode === 'manual' || view.tapCounting === true
    const status = counterStatus(view, cameraIssue)
    const coach = paused || tapToCount ? undefined : coachBanner(view)
    return {
        kind: 'counter',
        title,
        count: view.count ?? 0,
        ...(target !== undefined ? { target } : {}),
        ...(setLabel !== undefined ? { setLabel } : {}),
        ...(status ? { status } : {}),
        ...(coach ? { coach } : {}),
        cameraLive:
            view.mode === 'camera' &&
            !view.tapCounting &&
            !paused &&
            phase === 'work',
        tapToCount,
        paused,
        ...(view.rejected && !tapToCount && !paused
            ? {
                  rejectedNotice:
                      view.rejected.reason === 'outOfFrame'
                          ? ko.workout.rejectedOutOfFrame
                          : ko.workout.rejected,
              }
            : {}),
    }
}

function coachBanner(view: WorkoutView): CoachBanner | undefined {
    const { camera, exerciseId } = view
    if (!camera) return undefined
    if (camera.message && exerciseId)
        return camera.message.kind === 'fixed'
            ? { text: COACH_LINES.fixed.show, tone: 'good' }
            : {
                  text: formLine(camera.message.cue, exerciseId).show,
                  tone: 'correct',
              }
    switch (camera.stage) {
        case 'starting':
            return { text: ko.workout.cameraStarting, tone: 'guide' }
        case 'recovering':
            return { text: COACH_LINES.recovering.show, tone: 'guide' }
        case 'framing':
        case 'lost':
            return {
                text: camera.issue
                    ? SETUP_LINES[camera.issue].show
                    : COACH_LINES.lost.show,
                tone: 'guide',
            }
        case 'hold':
            return { text: COACH_LINES.hold.show, tone: 'guide' }
        case 'countdown':
            return {
                text: COACH_LINES.hold.show,
                tone: 'guide',
                ...(camera.startsAt !== undefined
                    ? { startsAt: camera.startsAt }
                    : {}),
            }
        case 'learning':
            return {
                text: camera.learning
                    ? ko.workout.learning(
                          camera.learning.seen,
                          camera.learning.target
                      )
                    : COACH_LINES.learn.show,
                tone: 'guide',
            }
        case 'active':
        case 'suspended':
        case 'tapping':
            return undefined
    }
}

/** Whether the run screen is on a camera-counted set (or one paused mid-way). */
export function isCameraSet(
    view: WorkoutView,
    lastActive: ActivePhase | undefined
): boolean {
    const phase = view.phase === 'paused' ? lastActive : view.phase
    return phase === 'work' && view.mode === 'camera' && !view.tapCounting
}

function timerCaption(view: WorkoutView, phase: ActivePhase): string {
    if (phase === 'work' && view.target?.type === 'time')
        return ko.workout.targetSeconds(view.target.seconds)
    if (phase === 'rest' && view.exerciseName)
        return ko.workout.next(view.exerciseName)
    return view.adjustment ?? ''
}

function counterStatus(
    view: WorkoutView,
    cameraIssue: PoseIssue | null
): { message: string; tone: Tone } | undefined {
    if (view.tapCounting)
        return {
            message: cameraIssue
                ? ko.workout.poseIssue[cameraIssue]
                : ko.workout.fallback,
            tone: 'warning',
        }
    if (
        view.mode === 'manual' &&
        view.exerciseId !== undefined &&
        view.trialRequired.includes(view.exerciseId)
    )
        return { message: ko.workout.trial, tone: 'info' }
    // The coach's own line says what to do; a second notice would compete with it.
    if (view.mode !== 'camera' || view.camera) return undefined
    if (view.tracking === 'outOfFrame')
        return { message: ko.workout.tracking.outOfFrame, tone: 'warning' }
    if (view.rateLevel === 'degraded')
        return { message: ko.workout.slow, tone: 'warning' }
    if (view.tracking === 'calibrating')
        return { message: ko.workout.tracking.calibrating, tone: 'info' }
    return undefined
}
