import type { RestSide } from '@yo/domain'
import { estimateNoise } from '../signals/noise'

export interface RestBaselineOptions {
    /**
     * `auto`: calibrate from the first still window of samples by itself.
     * `external`: wait for `calibrate()` (the ready pose); used by the set tracker so a
     * user who starts on the box or walks into the frame cannot poison the baseline.
     */
    readonly mode: 'auto' | 'external'
    /** Samples in the still window used by `auto` calibration. */
    readonly calibrationSamples: number
    /** Allowed spread of that window, as a fraction of the threshold gap. */
    readonly stillness: number
    /** Fraction of the gap to move per settled-at-rest sample (slow drift following). */
    readonly driftRate: number
    /** Rolling window for self-healing. */
    readonly healWindowMs: number
    /** History needed before healing can trigger. */
    readonly healMinSpanMs: number
    /** Quantile of raw values taken as the rest level (mirrored for rest high). */
    readonly healQuantile: number
}

export const REST_BASELINE_DEFAULTS: RestBaselineOptions = {
    mode: 'auto',
    calibrationSamples: 8,
    stillness: 0.25,
    driftRate: 0.02,
    healWindowMs: 4_000,
    healMinSpanMs: 3_000,
    healQuantile: 0.1,
}

/**
 * Rest level of a height signal (e.g. hip height standing on the floor), so thresholds
 * can be expressed as rises above rest, independent of where the phone stands.
 *
 * * Calibration: from the ready pose (`calibrate`) or, in `auto` mode, from the first
 *   window of samples that is still; failing both, from the rest-side quantile of the
 *   first ~3 s of history.
 * * Drift: follows slow drift only while the counter is settled at rest (`track`).
 * * Self-healing: keeps ~4 s of raw values; if the rest-side quantile (p10 for rest
 *   low, p90 for rest high) sits more than one threshold gap away from the baseline,
 *   the baseline was wrong (user started on the box, phone moved) and jumps there.
 */
export class RestBaseline {
    private readonly options: RestBaselineOptions
    private readonly pending: number[] = []
    private readonly history: { t: number; v: number }[] = []
    private value: number | undefined

    constructor(
        private readonly restSide: RestSide,
        private readonly gap: number,
        options: Partial<RestBaselineOptions> = {}
    ) {
        this.options = { ...REST_BASELINE_DEFAULTS, ...options }
        if (!(gap > 0)) throw new RangeError('gap must be positive')
    }

    get isCalibrated(): boolean {
        return this.value !== undefined
    }

    get current(): number | undefined {
        return this.value
    }

    reset(): void {
        this.pending.length = 0
        this.history.length = 0
        this.value = undefined
    }

    calibrate(value: number): void {
        if (!Number.isFinite(value)) return
        this.value = value
        this.pending.length = 0
    }

    /**
     * Feeds one raw sample. Returns `'calibrated'` or `'healed'` when the baseline was
     * (re)established by this sample, otherwise null.
     */
    observe(raw: number, t: number): 'calibrated' | 'healed' | null {
        this.history.push({ t, v: raw })
        while (
            this.history.length > 0 &&
            (this.history[0] as { t: number }).t < t - this.options.healWindowMs
        ) {
            this.history.shift()
        }
        if (this.value === undefined) {
            if (this.options.mode === 'auto' && this.autoCalibrate(raw))
                return 'calibrated'
            // No still moment came (very noisy camera, user started moving at once):
            // after enough history, the rest-side quantile is the best estimate.
            return this.calibrateFromHistory(t) ? 'calibrated' : null
        }
        return this.heal(t) ? 'healed' : null
    }

    /** Nudges the baseline toward a raw value observed while settled at rest. */
    track(rawAtRest: number): void {
        if (this.value === undefined) return
        this.value += this.options.driftRate * (rawAtRest - this.value)
    }

    private autoCalibrate(raw: number): boolean {
        this.pending.push(raw)
        if (this.pending.length > this.options.calibrationSamples)
            this.pending.shift()
        if (this.pending.length < this.options.calibrationSamples) return false
        const spread = Math.max(...this.pending) - Math.min(...this.pending)
        // The noise floor widens the band on a noisy camera but never beyond the gap.
        const band = Math.max(
            this.options.stillness * this.gap,
            Math.min(5 * estimateNoise(this.pending), this.gap)
        )
        if (spread > band) return false
        const sorted = this.pending.toSorted((a, b) => a - b)
        this.calibrate(sorted[Math.floor(sorted.length / 2)] as number)
        return true
    }

    private calibrateFromHistory(t: number): boolean {
        const level = this.restLevel(t)
        if (level === undefined) return false
        this.calibrate(level)
        return true
    }

    private heal(t: number): boolean {
        const estimate = this.restEstimate(t)
        // The estimate itself is noisy: on a noisy camera a heal must clear the gap by
        // more than its own uncertainty, or noise moves a correct baseline mid-set and
        // the counter loses the rep in progress (trial #4, M8).
        if (
            estimate === undefined ||
            Math.abs(estimate.level - (this.value as number)) <=
                this.gap + HEAL_SIGMAS * estimate.sigma
        )
            return false
        this.value = estimate.level
        return true
    }

    /**
     * Rest-side quantile of the rolling history, once it spans long enough.
     *
     * Trial #3, m8: a quantile of raw samples is biased by the sensor noise (p10 of a
     * noisy rest sits ~1.28 σ below the true rest), which on a low box and a noisy camera
     * put the baseline a whole near-threshold away from rest, so rest read as movement
     * and the set never idle-stopped. The quantile is therefore taken over a short moving
     * average (noise ÷ √n) and corrected by the remaining expected bias.
     */
    private restLevel(t: number): number | undefined {
        return this.restEstimate(t)?.level
    }

    private restEstimate(
        t: number
    ): { level: number; sigma: number } | undefined {
        const first = this.history[0]
        if (!first || t - first.t < this.options.healMinSpanMs) return undefined
        const values = this.history.map((s) => s.v)
        const n = Math.min(SMOOTHING_SAMPLES, values.length)
        const averaged: number[] = []
        let sum = 0
        for (let i = 0; i < values.length; i++) {
            sum += values[i] as number
            if (i >= n) sum -= values[i - n] as number
            if (i >= n - 1) averaged.push(sum / n)
        }
        const sorted = averaged.toSorted((a, b) => a - b)
        const q =
            this.restSide === 'low'
                ? this.options.healQuantile
                : 1 - this.options.healQuantile
        const quantile = sorted[Math.round((sorted.length - 1) * q)] as number
        const sigma = estimateNoise(values) / Math.sqrt(n)
        const bias = normalQuantile(1 - this.options.healQuantile) * sigma
        // The rest cluster is skewed on a noisy camera (height is a ratio to a noisy
        // torso length), so a quantile sits below its centre. Re-centre on the median
        // of the samples near the estimate, which movement samples rarely reach.
        let level = this.restSide === 'low' ? quantile + bias : quantile - bias
        const width = Math.max(0.5 * this.gap, 2 * estimateNoise(values))
        for (let i = 0; i < 2; i++) {
            const near = values
                .filter((v) => Math.abs(v - level) <= width)
                .toSorted((a, b) => a - b)
            if (near.length < values.length * 0.2) break
            level = near[near.length >> 1] as number
        }
        return { level, sigma }
    }
}

/** A heal must exceed the gap by this many σ of the averaged samples. */
const HEAL_SIGMAS = 3

/** Samples averaged before taking the rest-side quantile (~0.13 s at 30 fps; shorter than any rest dwell). */
const SMOOTHING_SAMPLES = 4

/** Horner evaluation of a polynomial, highest coefficient first. */
function poly(k: readonly number[], x: number): number {
    return k.reduce((acc, coef) => acc * x + coef, 0)
}

/** Standard-normal quantile for the few probabilities used here (Acklam's rational). */
function normalQuantile(p: number): number {
    // Good to 1e-9 for 0 < p < 1; only p ≈ 0.9 is used.
    const a = [
        -39.6968302866538, 220.946098424521, -275.928510446969,
        138.357751867269, -30.6647980661472, 2.50662827745924,
    ]
    const b = [
        -54.4760987982241, 161.585836858041, -155.698979859887,
        66.8013118877197, -13.2806815528857,
    ]
    const c = [
        -0.00778489400243029, -0.322396458041136, -2.40075827716184,
        -2.54973253934373, 4.37466414146497, 2.93816398269878,
    ]
    const d = [
        0.00778469570904146, 0.32246712907004, 2.445134137143, 3.75440866190742,
    ]
    const lo = 0.02425
    if (p < lo) {
        const q = Math.sqrt(-2 * Math.log(p))
        return poly(c, q) / (poly(d, q) * q + 1)
    }
    if (p > 1 - lo) return -normalQuantile(1 - p)
    const q = p - 0.5
    const r = q * q
    return (poly(a, r) * q) / (poly(b, r) * r + 1)
}
