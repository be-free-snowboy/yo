import type { StartWorkoutRequest, WorkoutView } from '@yo/application'
import type { ExerciseId, SessionId } from '@yo/domain'
import { canPerform, framesFor } from './camera'
import type { Phone } from './phone'

/** Lets the background writes of a frame burst (the saved set progress) land. */
export const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

/** What the person does in one work phase. */
export type SetAction =
    /** Reps in front of the camera (default: the target). */
    | { readonly kind: 'camera'; readonly reps?: number }
    /** Taps on the big count button (default: the target). */
    | { readonly kind: 'tap'; readonly reps?: number }
    /** A timed set: hold until the timer ends, or stop after `seconds` ("다음"). */
    | { readonly kind: 'hold'; readonly seconds?: number }

export interface WorkoutRecord {
    readonly sessionId: SessionId
    /** The last view: the summary's numbers (`finished`), or where `until` stopped. */
    readonly view: WorkoutView
    /** Every work phase the person saw, in order. */
    readonly sets: readonly {
        readonly exerciseId: ExerciseId
        readonly mode: WorkoutView['mode']
        readonly target: WorkoutView['target']
    }[]
}

function unwrapView(
    result: Awaited<ReturnType<Phone['app']['workout']['tick']>>
): WorkoutView {
    if (!result.ok)
        throw new Error(`workout: ${result.error.code} ${result.error.message}`)
    return result.value
}

/**
 * Plays one work phase the way the person does it: reps in front of the camera, taps,
 * or holding a timed set while the screen counts down. A camera set is never touched:
 * it must end by itself once the person stands still (P1), or the journey fails.
 */
export async function playSet(
    phone: Phone,
    view: WorkoutView,
    action: SetAction | undefined,
    frameSeed: number
): Promise<WorkoutView> {
    const { app, process } = phone
    const before = view.completedSets
    const target =
        view.target?.type === 'reps' ? view.target.reps : view.target?.seconds
    if (view.mode === 'timer') {
        const seconds = action?.kind === 'hold' ? action.seconds : undefined
        if (seconds === undefined) {
            phone.clock.set(view.endsAt!)
            return unwrapView(await app.workout.tick())
        }
        phone.clock.advance(seconds * 1000)
        return unwrapView(await app.workout.skip())
    }
    // Every counted exercise opens the camera now. One this harness cannot perform (or a
    // person who prefers it) is switched to counting by hand on the run screen.
    const byHand =
        view.mode === 'camera' &&
        (action?.kind === 'tap' || !canPerform(view.exerciseId!))
    if (byHand) unwrapView(await app.workout.countByHand())
    if (view.mode === 'camera' && !byHand) {
        // The choice holds for the rest of the workout until the camera is asked for again.
        if (view.tapCounting) unwrapView(await app.workout.retryCamera())
        const reps =
            action?.kind === 'camera' ? (action.reps ?? target) : target
        const frames = framesFor(view.exerciseId!, reps ?? 0, {
            startMs: phone.clock.now(),
            seed: frameSeed,
        })
        phone.clock.set(frames.at(-1)!.timestampMs)
        process.pose.emit(frames)
        await settle()
        const after = unwrapView(await app.workout.tick())
        if (after.completedSets > before || after.phase !== 'work') return after
        // P1: a camera set ends by itself once the person stops moving.
        throw new Error(
            `camera set of ${view.exerciseId} did not end by itself (count ${after.count})`
        )
    }
    // Counted by hand.
    const reps = action?.kind === 'tap' ? (action.reps ?? target) : target
    let current = view
    for (let i = 0; i < (reps ?? 0); i++) {
        phone.clock.advance(2000)
        current = unwrapView(await app.workout.tap())
        if (current.completedSets > before) return current
    }
    return unwrapView(await app.workout.completeSet())
}

/**
 * The whole workout from "시작" to the summary screen: countdowns and rests run out on
 * the wall clock, every work phase is played by `act` (default: the target).
 */
export async function workout(
    phone: Phone,
    request: StartWorkoutRequest,
    act: (view: WorkoutView) => SetAction | undefined = () => undefined,
    options: { readonly until?: (view: WorkoutView) => boolean } = {}
): Promise<WorkoutRecord> {
    const started = await phone.app.workout.start(request)
    if (!started.ok)
        throw new Error(`start: ${started.error.code} ${started.error.message}`)
    return play(phone, started.value, act, options)
}

/** Continues a workout from `view` (e.g. after `resumeUnfinished`). */
export async function play(
    phone: Phone,
    view: WorkoutView,
    act: (view: WorkoutView) => SetAction | undefined = () => undefined,
    options: { readonly until?: (view: WorkoutView) => boolean } = {}
): Promise<WorkoutRecord> {
    const sets: WorkoutRecord['sets'][number][] = []
    let current = view
    let seed = 100
    while (current.phase !== 'finished') {
        if (options.until?.(current)) break
        switch (current.phase) {
            case 'prepare':
            case 'rest':
                phone.clock.set(current.endsAt!)
                current = unwrapView(await phone.app.workout.tick())
                break
            case 'paused':
                current = unwrapView(await phone.app.workout.resume())
                break
            case 'work':
                sets.push({
                    exerciseId: current.exerciseId!,
                    mode: current.mode,
                    target: current.target,
                })
                current = await playSet(phone, current, act(current), seed++)
                break
            default:
                throw new Error(`unexpected phase ${current.phase}`)
        }
    }
    return { sessionId: current.sessionId, view: current, sets }
}
