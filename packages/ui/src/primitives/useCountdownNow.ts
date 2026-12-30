import { useEffect, useRef, useState } from 'react'
import { AppState } from 'react-native'
import { msUntilNextSecond, remainingMs } from '../geometry/timer'

/** A source of wall-clock milliseconds. Injected so tests and the app control time. */
export type Clock = () => number

export const systemClock: Clock = () => Date.now()

/** Delay past a second boundary so the re-render lands on the new second. */
const BOUNDARY_EPSILON_MS = 8

/**
 * Wall-clock "now" that re-renders exactly when the displayed second of a countdown to
 * `endsAt` changes — never a ticking counter (invariant 6). Also resynchronises when the
 * app returns to the foreground, so a timer that ran while the phone was locked shows
 * the true remaining time immediately.
 */
export function useCountdownNow(
    endsAt: number,
    active: boolean,
    clock: Clock = systemClock
): number {
    const [now, setNow] = useState(clock)
    // Read the latest clock without re-subscribing when callers pass an inline lambda.
    const clockRef = useRef(clock)
    clockRef.current = clock

    useEffect(() => {
        if (!active) return undefined
        let handle: ReturnType<typeof setTimeout> | undefined
        const tick = () => {
            if (handle !== undefined) clearTimeout(handle)
            handle = undefined
            const t = clockRef.current()
            setNow(t)
            const delay = msUntilNextSecond(remainingMs(endsAt, t))
            if (delay !== null) {
                handle = setTimeout(tick, delay + BOUNDARY_EPSILON_MS)
            }
        }
        tick()
        const subscription = AppState.addEventListener('change', (state) => {
            if (state === 'active') tick()
        })
        return () => {
            if (handle !== undefined) clearTimeout(handle)
            subscription.remove()
        }
    }, [endsAt, active])

    return now
}
