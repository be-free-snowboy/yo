export interface Point {
    readonly x: number
    readonly y: number
}

export interface TrendLine {
    readonly slope: number
    readonly intercept: number
    at(x: number): number
}

export function median(values: readonly number[]): number {
    if (values.length === 0) return Number.NaN
    const sorted = values.toSorted((a, b) => a - b)
    const mid = sorted.length >> 1
    return sorted.length % 2 === 1
        ? (sorted[mid] as number)
        : ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2
}

/**
 * Theil–Sen line: the median of all pairwise slopes (spec: one wrong count must not
 * swing the trend). Robust to up to ~29 % outliers. Needs two distinct x values.
 */
export function theilSen(points: readonly Point[]): TrendLine | undefined {
    const slopes: number[] = []
    for (let i = 0; i < points.length; i++) {
        for (let j = i + 1; j < points.length; j++) {
            const a = points[i] as Point
            const b = points[j] as Point
            if (b.x !== a.x) slopes.push((b.y - a.y) / (b.x - a.x))
        }
    }
    if (slopes.length === 0) return undefined
    const slope = median(slopes)
    const intercept = median(points.map((p) => p.y - slope * p.x))
    return Object.freeze({
        slope,
        intercept,
        at: (x: number) => intercept + slope * x,
    })
}
