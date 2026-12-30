/**
 * Compares a repetition with the user's own first repetitions of the same set.
 *
 * Every number was fixed on 380 clips of 26 people doing seven exercises, and then judged
 * once on the clips that were kept apart: 4 % of unchanged sets were remarked on, and 98 %
 * of changes of 15° were found (experiments/camera-replacement). It holds for the trunk
 * and the body line only; knees and elbows wobble too much and must not be judged this way.
 */
export const SELF_REFERENCE = {
    /** Repetitions that make the reference. */
    reps: 4,
    /** Of those, how many must have been seen clearly. */
    seen: 3,
    /** A reference that wobbles more than this many degrees is no reference. */
    quiet: 6,
    /** Nobody is steadier than this; the model alone wobbles as much. */
    steady: 2,
    strictness: 2.18,
    least: 3,
} as const

export type SelfVerdict = 'ok' | 'off' | 'unseen'

export class SelfReference {
    private readonly first: (number | null)[] = []
    private middle = 0
    /** Degrees above `middle` at which the coach speaks; `null` keeps it silent. */
    private allowed: number | null = null

    /**
     * Judges one repetition by its angle at the far end (`null` = not clear). The first
     * repetitions only teach. One verdict may be a slip: the coach speaks when two of
     * three agree, which is the median of three that the experiment measured.
     */
    judge(value: number | null): SelfVerdict {
        if (this.first.length < SELF_REFERENCE.reps) {
            this.first.push(value)
            if (this.first.length === SELF_REFERENCE.reps) this.settle()
            return 'ok'
        }
        if (value === null || this.allowed === null) return 'unseen'
        // Only the worse direction is a fault: standing straighter is not.
        return value - this.middle > this.allowed ? 'off' : 'ok'
    }

    forget(): void {
        this.first.length = 0
        this.allowed = null
    }

    private settle(): void {
        const seen = this.first.filter((v): v is number => v !== null)
        if (seen.length < SELF_REFERENCE.seen) return
        this.middle = median(seen)
        const mean = seen.reduce((sum, v) => sum + v, 0) / seen.length
        const wobble = Math.sqrt(
            seen.reduce((sum, v) => sum + (v - mean) ** 2, 0) /
                (seen.length - 1)
        )
        const { quiet, steady, strictness, least } = SELF_REFERENCE
        if (wobble > quiet) return
        this.allowed = Math.max(least, strictness * Math.max(steady, wobble))
    }
}

export function median(values: readonly number[]): number {
    const sorted = [...values].toSorted((a, b) => a - b)
    const half = sorted.length >> 1
    return sorted.length % 2 === 1
        ? (sorted[half] as number)
        : ((sorted[half - 1] as number) + (sorted[half] as number)) / 2
}
