import type { RepDurationRange } from '@yo/domain'
import type { RepCandidate } from './hysteresis-counter'

export type RejectionReason =
    | 'tooFast'
    | 'tooSlow'
    | 'outOfFrame'
    | 'shallow'
    /** Touched the far side but did not stay there (trial #5, M8). */
    | 'brief'
    /** A lone rep after stillness that no second rep confirmed (trial #5, M8). */
    | 'unconfirmed'

export interface RepGateOptions {
    /** Accept reps down to `repMs.min × minFactor`. */
    readonly minFactor: number
    /** Accept reps up to `repMs.max × maxFactor`. */
    readonly maxFactor: number
    /** Reject a rep if pose data was missing for longer than this within it. */
    readonly maxGapMs: number
    /**
     * Least time beyond the far threshold, as a share of `repMs.min` (trial #5, M8). A
     * real rep holds the far side (the step-up stands on the box) for about a third of
     * its duration; camera noise that reaches the far threshold crosses it and comes
     * back within a few frames. `repMs.min` is half the user's quickest trial rep, so
     * the hold scales with the tempo the user showed in the trial.
     */
    readonly minFarShare: number
}

export const REP_GATE_DEFAULTS: RepGateOptions = {
    minFactor: 0.7,
    maxFactor: 1.5,
    maxGapMs: 500,
    minFarShare: 0.3,
}

/** Decides whether a candidate excursion is a genuine repetition. */
export class RepGate {
    private readonly options: RepGateOptions

    constructor(
        private readonly repMs: RepDurationRange,
        options: Partial<RepGateOptions> = {}
    ) {
        this.options = { ...REP_GATE_DEFAULTS, ...options }
    }

    evaluate(
        candidate: RepCandidate,
        longestGapMs: number
    ): RejectionReason | null {
        if (longestGapMs > this.options.maxGapMs) return 'outOfFrame'
        if (candidate.durationMs < this.repMs.min * this.options.minFactor)
            return 'tooFast'
        if (candidate.durationMs > this.repMs.max * this.options.maxFactor)
            return 'tooSlow'
        if (candidate.farMs < this.repMs.min * this.options.minFarShare)
            return 'brief'
        return null
    }
}
