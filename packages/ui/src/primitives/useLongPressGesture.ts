import { useEffect, useMemo, useRef } from 'react'
import { LongPressSequencer } from './LongPressSequencer'
import { systemClock, type Clock } from './useCountdownNow'

export interface LongPressGestureOptions {
    readonly onLongPress?: (() => void) | undefined
    readonly onDoubleLongPress?: (() => void) | undefined
    readonly windowMs: number
    readonly clock?: Clock | undefined
}

/**
 * Returns a long-press handler that distinguishes single from double long presses.
 * Without `onDoubleLongPress`, single long presses fire immediately (no latency).
 */
export function useLongPressGesture({
    onLongPress,
    onDoubleLongPress,
    windowMs,
    clock = systemClock,
}: LongPressGestureOptions): () => void {
    const sequencer = useMemo(
        () => new LongPressSequencer(windowMs),
        [windowMs]
    )
    const pending = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
    const latest = useRef({ onLongPress, onDoubleLongPress })
    latest.current = { onLongPress, onDoubleLongPress }

    useEffect(
        () => () => {
            if (pending.current !== undefined) clearTimeout(pending.current)
        },
        []
    )

    return () => {
        const { onLongPress: single, onDoubleLongPress: double } =
            latest.current
        if (double === undefined) {
            single?.()
            return
        }
        if (sequencer.register(clock()) === 'double') {
            if (pending.current !== undefined) clearTimeout(pending.current)
            pending.current = undefined
            double()
            return
        }
        pending.current = setTimeout(() => {
            pending.current = undefined
            sequencer.reset()
            latest.current.onLongPress?.()
        }, windowMs)
    }
}
