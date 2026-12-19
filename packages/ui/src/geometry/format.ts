/** Rounds a 0…n ratio to a whole percentage (no clamping: 130 % is meaningful). */
export function toPercent(ratio: number): number {
    if (!Number.isFinite(ratio) || ratio < 0) return 0
    return Math.round(ratio * 100)
}

export function formatPercent(ratio: number): string {
    return `${toPercent(ratio)}%`
}

export type DeltaDirection = 'up' | 'down' | 'flat'

export function deltaDirection(delta: number, epsilon = 1e-9): DeltaDirection {
    if (!Number.isFinite(delta) || Math.abs(delta) <= epsilon) return 'flat'
    return delta > 0 ? 'up' : 'down'
}

/** `+3`, `−2`, `0` with a true minus sign, as iOS formats signed values. */
export function formatSigned(value: number, fractionDigits = 0): string {
    const rounded = Number(value.toFixed(fractionDigits))
    if (rounded === 0) return (0).toFixed(fractionDigits)
    const body = Math.abs(rounded).toFixed(fractionDigits)
    return rounded > 0 ? `+${body}` : `\u2212${body}`
}
