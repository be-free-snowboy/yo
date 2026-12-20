import type { GoalHistory, LocalDate, SetPiece } from '@yo/domain'

/**
 * What the goal history says about recent changes, derived from the versions themselves
 * (invariant 4) rather than from stored labels:
 * an *increase* is a revision with more volume than the one it replaced, starting
 * exactly one week after it; a *deload* is a drop of at least 25 % right after a run
 * of increases.
 */
export class GoalTrend {
    constructor(private readonly history: GoalHistory) {}

    /** Versions in effect up to `date`, oldest first. */
    private upTo(date: LocalDate): SetPiece[] {
        return this.history.all().filter((p) => !p.validFrom.isAfter(date))
    }

    /** Consecutive weekly increases ending with the goal in effect on `date`. */
    increaseStreak(date: LocalDate): number {
        const versions = this.upTo(date)
        let streak = 0
        for (let i = versions.length - 1; i > 0; i--) {
            const current = versions[i] as SetPiece
            const previous = versions[i - 1] as SetPiece
            if (!isIncrease(previous, current)) break
            // A return from a recovery week only gets back to where it was: not an
            // increase, and it ends the run (trial #2, m5).
            const beforeDeload = versions[i - 2]
            if (
                beforeDeload &&
                current.sameGoalAs(beforeDeload) &&
                previous.volume() <= beforeDeload.volume() * 0.75
            )
                break
            streak++
        }
        return streak
    }

    /** The goal a recovery week replaced, when the goal on `date` is a recovery week. */
    deloadedFrom(date: LocalDate, minStreak: number): SetPiece | undefined {
        const versions = this.upTo(date)
        const current = versions.at(-1)
        const previous = versions.at(-2)
        if (!current || !previous) return undefined
        if (current.volume() > previous.volume() * 0.75) return undefined
        const before = new GoalTrend(this.history).increaseStreak(
            previous.validFrom
        )
        return before >= minStreak ? previous : undefined
    }
}

function isIncrease(previous: SetPiece, current: SetPiece): boolean {
    return (
        current.volume() > previous.volume() &&
        previous.validFrom.daysUntil(current.validFrom) === 7
    )
}
