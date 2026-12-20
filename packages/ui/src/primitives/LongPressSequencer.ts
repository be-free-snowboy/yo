/**
 * Classifies long presses on workout screens: a single long press toggles pause, two
 * long presses within `windowMs` skip (YO_ARCHITECTURE.md §4, timer mode). Pure and
 * clock-agnostic: callers pass timestamps.
 */
export type LongPressKind = 'pending' | 'double'

export class LongPressSequencer {
    private lastAt: number | null = null

    constructor(readonly windowMs: number) {
        if (!(windowMs > 0)) {
            throw new RangeError(`windowMs must be > 0 (got ${windowMs})`)
        }
    }

    /**
     * Registers a long press at `at`. Returns `double` when it completes a pair (the
     * sequence then resets), otherwise `pending` — the caller resolves it as a single
     * long press once `windowMs` passes without another.
     */
    register(at: number): LongPressKind {
        if (this.lastAt !== null && at - this.lastAt <= this.windowMs) {
            this.lastAt = null
            return 'double'
        }
        this.lastAt = at
        return 'pending'
    }

    reset(): void {
        this.lastAt = null
    }
}
