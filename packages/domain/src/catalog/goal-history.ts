import type { ExerciseId } from '../shared/ids'
import type { LocalDate } from '../shared/local-date'
import { InvariantViolation } from '../shared/errors'
import type { SetPiece } from './set-piece'

/**
 * Every version of one exercise's goal in effect order. Answers "what was the goal on
 * date X" and "when and why did it change" for reports.
 */
export class GoalHistory {
    private readonly versions: readonly SetPiece[]

    constructor(
        readonly exerciseId: ExerciseId,
        versions: readonly SetPiece[]
    ) {
        const revisions = new Set<number>()
        for (const v of versions) {
            if (v.exerciseId !== exerciseId)
                throw new InvariantViolation('GoalHistory mixes exercises')
            if (revisions.has(v.revision))
                throw new InvariantViolation(
                    `GoalHistory has two versions with revision ${v.revision}`
                )
            revisions.add(v.revision)
        }
        // Effect order: by validFrom, and on the same day the higher revision wins, so the
        // order never depends on how the versions were loaded (trial #1, M5).
        this.versions = Object.freeze(
            [...versions].toSorted(
                (a, b) =>
                    a.validFrom.compare(b.validFrom) || a.revision - b.revision
            )
        )
    }

    all(): readonly SetPiece[] {
        return this.versions
    }

    currentAt(date: LocalDate): SetPiece | undefined {
        let current: SetPiece | undefined
        for (const v of this.versions) {
            if (v.validFrom.isAfter(date)) break
            current = v
        }
        return current
    }

    latest(): SetPiece | undefined {
        return this.versions.at(-1)
    }

    /** The revision number the next version must carry. */
    nextRevision(): number {
        return (
            this.versions.reduce((max, v) => Math.max(max, v.revision), 0) + 1
        )
    }

    append(next: SetPiece): GoalHistory {
        return new GoalHistory(this.exerciseId, [...this.versions, next])
    }

    /** Versions that took effect within [start, end], excluding the very first goal. */
    changesBetween(start: LocalDate, end: LocalDate): SetPiece[] {
        return this.versions
            .slice(1)
            .filter((v) => v.validFrom.isWithin(start, end))
    }
}
