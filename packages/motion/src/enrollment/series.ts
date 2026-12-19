/** Small numeric helpers for enrollment analysis (pure, allocation-light). */

export function quantile(sorted: readonly number[], q: number): number {
    if (sorted.length === 0) return Number.NaN
    const pos = (sorted.length - 1) * q
    const lo = Math.floor(pos)
    const hi = Math.ceil(pos)
    const a = sorted[lo] as number
    const b = sorted[hi] as number
    return a + (b - a) * (pos - lo)
}

export function median(values: readonly number[]): number {
    return quantile(
        values.toSorted((a, b) => a - b),
        0.5
    )
}

/**
 * Resamples irregular (t, v) samples onto a uniform grid by linear interpolation,
 * bridging gaps up to `maxGapMs`. Returns null if a larger gap exists.
 */
export function resample(
    samples: readonly { t: number; v: number }[],
    hz: number,
    maxGapMs: number
): number[] | null {
    if (samples.length < 2) return null
    const step = 1000 / hz
    const out: number[] = []
    let j = 0
    const first = samples[0] as { t: number; v: number }
    const last = samples.at(-1) as { t: number; v: number }
    for (let t = first.t; t <= last.t; t += step) {
        while (
            j < samples.length - 2 &&
            (samples[j + 1] as { t: number }).t < t
        )
            j++
        const a = samples[j] as { t: number; v: number }
        const b = samples[j + 1] as { t: number; v: number }
        if (b.t - a.t > maxGapMs) return null
        const f = b.t === a.t ? 0 : (t - a.t) / (b.t - a.t)
        out.push(a.v + (b.v - a.v) * Math.min(Math.max(f, 0), 1))
    }
    return out
}

/**
 * Strongest normalized (biased) autocorrelation peak at lags in [minLag, maxLag]
 * samples, never beyond half the series so at least two periods support a peak.
 * The biased estimator decays with lag, so long-lag noise cannot masquerade as
 * repetition. 1 = perfectly periodic, ~0 = no repetition.
 */
export function periodicity(
    series: readonly number[],
    minLag: number,
    maxLag: number
): { strength: number; lag: number } {
    const n = series.length
    const mean = series.reduce((a, b) => a + b, 0) / n
    const centered = series.map((v) => v - mean)
    const energy = centered.reduce((a, v) => a + v * v, 0)
    if (energy < 1e-12) return { strength: 0, lag: 0 }
    let best = { strength: 0, lag: 0 }
    let prev = Number.POSITIVE_INFINITY
    let rising = false
    for (
        let lag = Math.max(1, minLag);
        lag <= Math.min(maxLag, Math.floor(n / 2));
        lag++
    ) {
        let sum = 0
        for (let i = 0; i + lag < n; i++)
            sum += (centered[i] as number) * (centered[i + lag] as number)
        const r = sum / energy
        // Only local maxima after the curve has started rising count as peaks.
        if (r > prev) rising = true
        else if (rising && prev > best.strength) {
            best = { strength: Math.min(prev, 1), lag: lag - 1 }
            rising = false
        }
        prev = r
    }
    return best
}
