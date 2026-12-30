/**
 * Pure countdown maths. Remaining time is always `endsAt − now` (YO_ARCHITECTURE.md
 * invariant 6): suspension, locking or a dropped frame can never corrupt a timer.
 */

/** Milliseconds left until `endsAt`, never negative. */
export function remainingMs(endsAt: number, now: number): number {
    if (!Number.isFinite(endsAt) || !Number.isFinite(now)) return 0
    return Math.max(0, endsAt - now)
}

/** Fraction of the phase still remaining, 1 → 0 (the ring shrinks as time passes). */
export function remainingFraction(
    remaining: number,
    durationMs: number
): number {
    if (!(durationMs > 0)) return 0
    return Math.min(1, Math.max(0, remaining / durationMs))
}

/** Fraction of the phase elapsed, 0 → 1. */
export function elapsedFraction(remaining: number, durationMs: number): number {
    if (!(durationMs > 0)) return 1
    return 1 - remainingFraction(remaining, durationMs)
}

/**
 * Whole seconds shown to the user. Rounds up, so "3" is shown for the whole final
 * 3 → 2 second and "0" appears only when time is really up.
 */
export function displaySeconds(remaining: number): number {
    return Math.ceil(Math.max(0, remaining) / 1000)
}

/** True during the final countdown window (default: the last 3 seconds). */
export function isFinalCountdown(remaining: number, windowMs = 3000): boolean {
    return remaining > 0 && remaining <= windowMs
}

/**
 * Delay until the displayed second next changes, so a clock can re-render exactly on
 * second boundaries instead of polling. `null` once time is up.
 */
export function msUntilNextSecond(remaining: number): number | null {
    if (remaining <= 0) return null
    const rest = remaining % 1000
    return rest === 0 ? 1000 : rest
}

/**
 * Formats whole seconds the way a workout timer shows them: `45`, `1:30`, `1:02:05`.
 */
export function formatClock(totalSeconds: number): string {
    const s = Math.max(0, Math.floor(totalSeconds))
    if (s < 60) return String(s)
    const hours = Math.floor(s / 3600)
    const minutes = Math.floor((s % 3600) / 60)
    const seconds = s % 60
    const ss = String(seconds).padStart(2, '0')
    if (hours === 0) return `${minutes}:${ss}`
    return `${hours}:${String(minutes).padStart(2, '0')}:${ss}`
}
