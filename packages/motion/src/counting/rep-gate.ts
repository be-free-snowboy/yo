import type { RepDurationRange } from '@yo/domain'
import type { RepCandidate } from './hysteresis-counter'

export type RejectionReason = 'tooFast' | 'tooSlow' | 'outOfFrame' | 'shallow'

export interface RepGateOptions {
    /** Accept reps down to `repMs.min × minFactor`. */
    readonly minFactor: number
    /** Accept reps up to `repMs.max × maxFactor`. */
    readonly maxFactor: number
    /** Reject a rep if pose data was missing for longer than this within it. */
    readonly maxGapMs: number
}

export const REP_GATE_DEFAULTS: RepGateOptions = {
    minFactor: 0.7,
    maxFactor: 1.5,
    maxGapMs: 500,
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
        return null
    }
}
