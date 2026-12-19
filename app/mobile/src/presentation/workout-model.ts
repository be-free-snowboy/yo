import type { WorkoutView } from '@yo/application'
import type { Tone } from '@yo/ui'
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
}

export interface FinishedModel {
    readonly kind: 'finished'
    readonly sessionId: string
}

export type WorkoutModel = TimerModel | CounterModel | FinishedModel

/**
 * Maps the application's `WorkoutView` to what the run screens draw. `lastActive` is the
 * phase before a pause (the view only says "paused"), kept by the screen.
 */
export function toWorkoutModel(
    view: WorkoutView,
    lastActive: ActivePhase | undefined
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
    const status = counterStatus(view)
    return {
        kind: 'counter',
        title,
        count: view.count ?? 0,
        ...(target !== undefined ? { target } : {}),
        ...(setLabel !== undefined ? { setLabel } : {}),
        ...(status ? { status } : {}),
        cameraLive:
            view.mode === 'camera' &&
            !view.tapCounting &&
            !paused &&
            phase === 'work',
        tapToCount,
        paused,
    }
}

function timerCaption(view: WorkoutView, phase: ActivePhase): string {
    if (phase === 'work' && view.target?.type === 'time')
        return ko.workout.targetSeconds(view.target.seconds)
    if (phase === 'rest' && view.exerciseName)
        return ko.workout.next(view.exerciseName)
    return view.adjustment ?? ''
}

function counterStatus(
    view: WorkoutView
): { message: string; tone: Tone } | undefined {
    if (view.tapCounting)
        return { message: ko.workout.fallback, tone: 'warning' }
    if (
        view.mode === 'manual' &&
        view.exerciseId !== undefined &&
        view.trialRequired.includes(view.exerciseId)
    )
        return { message: ko.workout.trial, tone: 'info' }
    if (view.mode !== 'camera') return undefined
    if (view.tracking === 'outOfFrame')
        return { message: ko.workout.tracking.outOfFrame, tone: 'warning' }
    if (view.rateLevel === 'degraded')
        return { message: ko.workout.slow, tone: 'warning' }
    if (view.tracking === 'calibrating')
        return { message: ko.workout.tracking.calibrating, tone: 'info' }
    return undefined
}
