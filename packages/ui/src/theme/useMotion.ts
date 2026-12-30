import { useMemo } from 'react'
import {
    Easing,
    useReducedMotion,
    withSpring,
    withTiming,
} from 'react-native-reanimated'
import type { DurationKey, SpringPreset } from './motion'
import { useReduceMotionOverride, useTheme } from './ThemeProvider'

/**
 * Turns motion tokens into Reanimated animations, honouring Reduce Motion: when it is
 * on, every helper returns the target value itself, so state changes apply instantly.
 *
 * Call the helpers on the JS thread (event handlers, effects) and assign the result to
 * a shared value: `scale.value = motion.spring(1.1)`.
 */
export interface MotionDriver {
    readonly reduced: boolean
    spring(to: number, preset?: SpringPreset): number
    timing(to: number, duration?: DurationKey | number): number
    /** Linear timing for animations that represent time itself (timer rings). */
    linear(to: number, durationMs: number): number
}

export function useMotion(): MotionDriver {
    const theme = useTheme()
    const override = useReduceMotionOverride()
    const system = useReducedMotion()
    const reduced = override ?? system

    return useMemo<MotionDriver>(() => {
        const { springs, durations } = theme.motion
        return {
            reduced,
            spring(to, preset = 'snappy') {
                if (reduced) return to
                return withSpring(to, { ...springs[preset] })
            },
            timing(to, duration = 'normal') {
                if (reduced) return to
                const ms =
                    typeof duration === 'number'
                        ? duration
                        : durations[duration]
                return withTiming(to, {
                    duration: ms,
                    easing: Easing.out(Easing.cubic),
                })
            },
            linear(to, durationMs) {
                return withTiming(to, {
                    duration: Math.max(0, durationMs),
                    easing: Easing.linear,
                })
            },
        }
    }, [reduced, theme.motion])
}
