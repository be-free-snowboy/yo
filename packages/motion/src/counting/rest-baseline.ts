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
        const level = this.restLevel(t)
        if (
            level === undefined ||
            Math.abs(level - (this.value as number)) <= this.gap
        )
            return false
        this.value = level
        return true
    }

    /** Rest-side quantile of the rolling history, once it spans long enough. */
    private restLevel(t: number): number | undefined {
        const first = this.history[0]
        if (!first || t - first.t < this.options.healMinSpanMs) return undefined
        const sorted = this.history.map((s) => s.v).toSorted((a, b) => a - b)
        const q =
            this.restSide === 'low'
                ? this.options.healQuantile
                : 1 - this.options.healQuantile
        return sorted[Math.round((sorted.length - 1) * q)] as number
    }
}
