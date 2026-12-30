import type { LiveCoaching, WorkoutView } from '@yo/application'
import type { DomainError, Result } from '@yo/domain'
import { useCallback, useEffect, useRef, useState } from 'react'
import { AppState } from 'react-native'
import { useNotification } from '../components/Notifications'
import { useYo } from '../composition/YoProvider'
import { errorNotification } from '../copy/error-copy'
import type { ActivePhase } from '../presentation/workout-model'
import { settle, type ShownError } from './outcome'

/** How often elapsed time is applied while a timed phase runs (display is timestamp-driven). */
const TICK_MS = 250

export interface WorkoutHandle {
    readonly view: WorkoutView | undefined
    /** The phase before a pause (the view only says "paused"). */
    readonly lastActive: ActivePhase | undefined
    completeSet(): void
    adjust(delta: 1 | -1): void
    tap(): void
    skip(): void
    togglePause(): void
    pause(): void
    resume(): void
    end(): void
    /** The run screens' voice toggle (this workout only). */
    setVoice(on: boolean): void
    /** Count this workout's camera sets by tapping (e.g. camera access refused). */
    countByHand(): void
    /** Count by camera again after it was given up on. */
    retryCamera(): void
    /** What the skeleton highlights now; read once per drawn frame. */
    live(): LiveCoaching | undefined
}

/**
 * The running workout for the run screens: the application's view, pushed by
 * `WorkoutSessionService.subscribe` (camera frames, ticks, commands), plus the commands.
 * While a phase is timed it ticks the service, and it catches up as soon as the app
 * returns to the foreground — remaining time is always `deadline − now` (invariant 6).
 */
export function useWorkout(): WorkoutHandle {
    const workout = useYo().workout
    const notify = useNotification()
    const [view, setView] = useState<WorkoutView | undefined>(() =>
        workout.view()
    )
    const mounted = useRef(false)
    const reported = useRef<string>(undefined)
    const lastActive = useRef<ActivePhase | undefined>(undefined)
    if (
        view &&
        (view.phase === 'prepare' ||
            view.phase === 'work' ||
            view.phase === 'rest')
    )
        lastActive.current = view.phase

    const report = useCallback(
        (error: Pick<ShownError, 'code'>) => {
            if (!mounted.current || reported.current === error.code) return
            reported.current = error.code
            notify(errorNotification(error))
        },
        [notify]
    )
    useEffect(() => {
        mounted.current = true
        const unsubscribe = workout.subscribe((change) => {
            if (change.type === 'view') setView(change.view)
            else report({ code: 'workout.background' })
        })
        return () => {
            mounted.current = false
            unsubscribe()
        }
    }, [report, workout])

    const apply = useCallback(
        (run: () => Promise<Result<WorkoutView, DomainError>>) => {
            void settle(run).then((settled) => {
                if (!mounted.current) return
                if (settled.ok) {
                    reported.current = undefined
                    setView(settled.value)
                } else if (settled.error.code !== 'workout.not_counting') {
                    report(settled.error)
                }
            })
        },
        [report]
    )

    const ticking =
        view !== undefined &&
        view.phase !== 'finished' &&
        view.phase !== 'paused' &&
        view.phase !== 'idle'
    useEffect(() => {
        if (!ticking) return undefined
        const timer = setInterval(() => apply(() => workout.tick()), TICK_MS)
        return () => clearInterval(timer)
    }, [ticking, apply, workout])

    useEffect(() => {
        const sub = AppState.addEventListener('change', (state) => {
            if (state === 'active' && workout.view())
                apply(() => workout.tick())
        })
        return () => sub.remove()
    }, [apply, workout])

    return {
        view,
        lastActive: lastActive.current,
        completeSet: () => apply(() => workout.completeSet()),
        adjust: (delta) => apply(() => workout.adjust(delta)),
        tap: () => apply(() => workout.tap()),
        skip: () => apply(() => workout.skip()),
        togglePause: () =>
            apply(() =>
                view?.phase === 'paused' ? workout.resume() : workout.pause()
            ),
        pause: () => apply(() => workout.pause()),
        resume: () => apply(() => workout.resume()),
        end: () => apply(() => workout.end()),
        setVoice: (on) => apply(() => workout.setVoice(on)),
        countByHand: () => apply(() => workout.countByHand()),
        retryCamera: () => apply(() => workout.retryCamera()),
        live: () => workout.live(),
    }
}
