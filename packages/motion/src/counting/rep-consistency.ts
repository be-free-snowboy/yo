import type { RejectionReason } from './rep-gate'

export interface RepConsistencyOptions {
    /** Accepted reps needed before the set's own reps become the yardstick. */
    readonly minHistory: number
    /** A rep shallower than this share of the median accepted range is noise. */
    readonly minRangeShare: number
    /** A rep shorter than this share of the median accepted duration is noise. */
    readonly minDurationShare: number
    /**
     * The first rep of a session (it may start the set from stillness) must last at
     * least this share of the template's `repMs.min` (the gate allows 0.7 of it).
     */
    readonly firstRepMinFactor: number
    /**
     * The first rep of a session must also reach this multiple of the far threshold's
     * distance from rest (height signals). Real reps overshoot the far threshold, which
     * sits at 70 % of the calibrated range; noise that starts a set barely crosses it.
     */
    readonly firstRepMinRangeShare: number
    /**
     * The two reps that open a session confirm each other only when the smaller of
     * the pair reaches these shares of the larger: range, duration and time held beyond
     * the far threshold (trial #5, M8).
     */
    readonly pairRangeShare: number
    readonly pairDurationShare: number
    readonly pairFarShare: number
}

/** What a rep is judged by: range of motion, duration and hold at the far side. */
export interface RepShape {
    readonly range: number
    readonly durationMs: number
    readonly farMs: number
}

export const REP_CONSISTENCY_DEFAULTS: RepConsistencyOptions = {
    minHistory: 3,
    minRangeShare: 0.6,
    minDurationShare: 0.45,
    firstRepMinFactor: 1,
    firstRepMinRangeShare: 1.4,
    pairRangeShare: 0.5,
    pairDurationShare: 0.4,
    pairFarShare: 0.15,
}

/**
 * Trial #4, M8: on a low step and a noisy camera, sensor noise alone can cross both
 * thresholds. Such "reps" are short or shallow next to the user's own reps: about half
 * their depth, or a third of their duration. Once a few reps are in, a candidate is
 * judged against the median of the reps accepted so far; before that, the first rep
 * (which may start the set from stillness) must last the template's full minimum.
 * A rejected candidate is reported, so the user still sees it and can add it with +1:
 * an undercount the user can correct is better than a silent overcount that would also
 * count as evidence for a goal increase.
 */
export class RepConsistency {
    private readonly options: RepConsistencyOptions
    private readonly ranges: number[] = []
    private readonly durations: number[] = []

    /**
     * @param repMinMs the template's `repMs.min`
     * @param farDistance distance from rest to the far threshold, or 0 when the signal
     *   has no rest baseline (the first-rep range check is then skipped)
     */
    constructor(
        private readonly repMinMs: number,
        private readonly farDistance: number,
        options: Partial<RepConsistencyOptions> = {}
    ) {
        this.options = { ...REP_CONSISTENCY_DEFAULTS, ...options }
    }

    evaluate(range: number, durationMs: number): RejectionReason | null {
        const o = this.options
        if (this.ranges.length === 0) {
            if (durationMs < o.firstRepMinFactor * this.repMinMs)
                return 'tooFast'
            return range < o.firstRepMinRangeShare * this.farDistance
                ? 'shallow'
                : null
        }
        if (this.ranges.length < o.minHistory) return null
        if (range < o.minRangeShare * median(this.ranges)) return 'shallow'
        if (durationMs < o.minDurationShare * median(this.durations))
            return 'tooFast'
        return null
    }

    /**
     * Whether `second` confirms `first` as the opening pair of a session: a person
     * repeats a movement; sensor noise rarely produces two excursions of the same
     * shape. Each must already have passed `evaluate`.
     */
    confirms(first: RepShape, second: RepShape): boolean {
        const o = this.options
        return (
            share(first.range, second.range) >= o.pairRangeShare &&
            share(first.durationMs, second.durationMs) >= o.pairDurationShare &&
            share(first.farMs, second.farMs) >= o.pairFarShare
        )
    }

    accept(range: number, durationMs: number): void {
        this.ranges.push(range)
        this.durations.push(durationMs)
    }

    reset(): void {
        this.ranges.length = 0
        this.durations.length = 0
    }
}

/** The smaller of two non-negative values as a share of the larger (1 when both are 0). */
function share(a: number, b: number): number {
    const hi = Math.max(a, b)
    return hi > 0 ? Math.min(a, b) / hi : 1
}

function median(values: readonly number[]): number {
    const sorted = values.toSorted((a, b) => a - b)
    const mid = sorted.length >> 1
    return sorted.length % 2 === 1
        ? (sorted[mid] as number)
        : ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2
}
