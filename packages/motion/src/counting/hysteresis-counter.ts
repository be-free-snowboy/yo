import type { RepThresholds, RestSide } from '@yo/domain'

/** `unknown` until the signal first settles on either side of the dead band. */
export type CounterPhase = 'unknown' | 'rest' | 'active'

/** A completed excursion away from rest and back — a candidate repetition. */
export interface RepCandidate {
    /** Last moment the signal was in the rest region before the excursion. */
    readonly startedAt: number
    /** Moment it re-entered the rest region. */
    readonly endedAt: number
    readonly durationMs: number
    /** Furthest value reached away from rest (for range of motion). */
    readonly extreme: number
    /** Deepest rest value (rest level) before the excursion. */
    readonly restValue: number
    /**
     * Time the signal spent beyond the far threshold during the excursion (between
     * consecutive samples that were both beyond it). A real rep dwells at the far end
     * (the step-up stands on the box); a noise excursion crosses and comes back.
     */
    readonly farMs: number
}

/**
 * Two-state hysteresis counter (spec "히스테리시스 상태기계").
 *
 * With `restSide: 'low'`, the signal becomes `active` when it rises to `high` and
 * returns to `rest` when it falls to `low`; a repetition is the return to rest.
 * Values inside (low, high) never change state, so jitter at a threshold cannot
 * double count. `restSide: 'high'` mirrors the comparisons (ADR 0006).
 *
 * An excursion that was already in progress when counting started (the signal's
 * first decisive state is `active`) is not counted — the user did not start at rest.
 */
export class HysteresisRepCounter {
    private phase: CounterPhase = 'unknown'
    private lastRestAt: number | undefined
    private restExtreme = 0
    private excursionRest = 0
    private extreme = 0
    private sawRest = false
    private farMs = 0
    private lastFarAt: number | undefined

    constructor(
        private readonly thresholds: RepThresholds,
        private readonly restSide: RestSide
    ) {}

    get currentPhase(): CounterPhase {
        return this.phase
    }

    reset(): void {
        this.phase = 'unknown'
        this.lastRestAt = undefined
        this.lastFarAt = undefined
        this.sawRest = false
    }

    /** True when `value` is inside the rest region (beyond the near threshold). */
    isAtRest(value: number): boolean {
        return this.restSide === 'low'
            ? value <= this.thresholds.low
            : value >= this.thresholds.high
    }

    /** True when `value` is beyond the far threshold. */
    isActive(value: number): boolean {
        return this.restSide === 'low'
            ? value >= this.thresholds.high
            : value <= this.thresholds.low
    }

    /** Feeds one filtered sample; returns a candidate when a repetition completes. */
    update(value: number, timestampMs: number): RepCandidate | null {
        if (this.isAtRest(value)) {
            const completed =
                this.phase === 'active' &&
                this.sawRest &&
                this.lastRestAt !== undefined
            const candidate: RepCandidate | null = completed
                ? {
                      startedAt: this.lastRestAt as number,
                      endedAt: timestampMs,
                      durationMs: timestampMs - (this.lastRestAt as number),
                      extreme: this.extreme,
                      restValue: this.excursionRest,
                      farMs: this.farMs,
                  }
                : null
            if (this.phase !== 'rest') this.restExtreme = value
            this.restExtreme =
                this.restSide === 'low'
                    ? Math.min(this.restExtreme, value)
                    : Math.max(this.restExtreme, value)
            this.phase = 'rest'
            this.lastFarAt = undefined
            this.sawRest = true
            this.lastRestAt = timestampMs
            return candidate
        }
        if (this.isActive(value)) {
            if (this.phase !== 'active') {
                this.extreme = value
                this.excursionRest = this.restExtreme
                this.farMs = 0
            } else if (this.lastFarAt !== undefined) {
                this.farMs += timestampMs - this.lastFarAt
            }
            this.phase = 'active'
            this.lastFarAt = timestampMs
        } else {
            this.lastFarAt = undefined
        }
        if (this.phase === 'active') {
            this.extreme =
                this.restSide === 'low'
                    ? Math.max(this.extreme, value)
                    : Math.min(this.extreme, value)
        }
        return null
    }
}
