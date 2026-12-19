/**
 * One Euro filter (Casiez, Roussel & Vogel, CHI 2012): an adaptive low-pass filter
 * that removes jitter at low speeds while keeping lag small at high speeds. Uses real
 * timestamps, so variable frame rates are handled.
 */
export interface OneEuroOptions {
    /** Minimum cutoff frequency (Hz); lower = smoother at rest. */
    readonly minCutoff: number
    /** Speed coefficient; higher = less lag during fast motion. */
    readonly beta: number
    /** Cutoff for the derivative (Hz). */
    readonly dCutoff: number
}

/** Tuned for signals scaled to their natural magnitude (≈ 1 unit per repetition). */
export const ONE_EURO_DEFAULTS: OneEuroOptions = {
    minCutoff: 1.5,
    beta: 1,
    dCutoff: 1,
}

export class OneEuroFilter {
    private prevValue: number | undefined
    private prevDeriv = 0
    private prevTime: number | undefined
    private readonly options: OneEuroOptions

    constructor(options: Partial<OneEuroOptions> = {}) {
        this.options = { ...ONE_EURO_DEFAULTS, ...options }
    }

    reset(): void {
        this.prevValue = undefined
        this.prevDeriv = 0
        this.prevTime = undefined
    }

    filter(value: number, timestampMs: number): number {
        if (this.prevValue === undefined || this.prevTime === undefined) {
            this.prevValue = value
            this.prevTime = timestampMs
            return value
        }
        // Duplicate or out-of-order samples carry no new information: keep the estimate.
        if (timestampMs <= this.prevTime) return this.prevValue
        const dt = (timestampMs - this.prevTime) / 1000
        const rawDeriv = (value - this.prevValue) / dt
        const deriv =
            this.prevDeriv +
            smoothing(this.options.dCutoff, dt) * (rawDeriv - this.prevDeriv)
        const cutoff =
            this.options.minCutoff + this.options.beta * Math.abs(deriv)
        const filtered =
            this.prevValue + smoothing(cutoff, dt) * (value - this.prevValue)
        this.prevValue = filtered
        this.prevDeriv = deriv
        this.prevTime = timestampMs
        return filtered
    }
}

function smoothing(cutoff: number, dt: number): number {
    const tau = 1 / (2 * Math.PI * cutoff)
    return 1 / (1 + tau / dt)
}
