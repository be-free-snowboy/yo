/** Robust white-noise σ from first differences (MAD), insensitive to slow movement. */
export function estimateNoise(values: readonly number[]): number {
    if (values.length < 3) return 0
    const diffs: number[] = []
    for (let i = 1; i < values.length; i++)
        diffs.push(Math.abs((values[i] as number) - (values[i - 1] as number)))
    const sorted = diffs.toSorted((a, b) => a - b)
    const mad = sorted[Math.floor(sorted.length / 2)] as number
    // |N(0, √2σ)| has median 0.6745·√2·σ.
    return mad / (0.6745 * Math.SQRT2)
}
