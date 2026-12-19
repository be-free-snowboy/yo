import type { Session } from '@yo/domain'

/** Days of readiness checks that define the user's usual pain. */
export const BASELINE_DAYS = 28

/**
 * The user's usual pain: the median of the readiness pain answers of recent sessions
 * (0 without any). It only relaxes the next-morning comparison of the pain light, never
 * the green band (Architecture §5).
 */
export function usualPain(sessions: readonly Session[]): number {
    const values = sessions
        .flatMap((s) => (s.readiness ? [s.readiness.pain as number] : []))
        .toSorted((a, b) => a - b)
    if (values.length === 0) return 0
    const mid = Math.floor(values.length / 2)
    return values.length % 2 === 1
        ? (values[mid] as number)
        : ((values[mid - 1] as number) + (values[mid] as number)) / 2
}
