import type { ExerciseId } from '../shared/ids'
import type { LocalDate } from '../shared/local-date'
import { InvariantViolation, type ValidationError } from '../shared/errors'
import type { Result } from '../shared/result'
import type { SetPieceId } from '../shared/ids'
import type { Exercise } from './exercise'
import type { GoalSource, SetPiece, Target } from './set-piece'

/** Seconds of work one repetition stands for when a reps goal becomes a timed goal. */
export const SECONDS_PER_REP = 3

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
        const ids = new Set(versions.map((v) => v.id))
        for (const v of versions) {
            if (v.supersedes !== undefined && !ids.has(v.supersedes))
                throw new InvariantViolation(
                    `GoalHistory version ${v.id} supersedes ${v.supersedes}, which is not in the history`
                )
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

    /**
     * The only safe way to make a new version: the revision number comes from the whole
     * history, so editing an older version while a newer one exists cannot collide.
     */
    revise(
        base: SetPiece,
        nextId: SetPieceId,
        changes: { sets?: number; target?: Target; restSec?: number },
        meta: { validFrom: LocalDate; source: GoalSource; reason?: string },
        exercise: Exercise
    ): Result<SetPiece, ValidationError> {
        if (!this.versions.some((v) => v.id === base.id)) {
            throw new InvariantViolation(
                `Cannot revise ${base.id}: it is not part of this history`
            )
        }
        return base.revise(
            nextId,
            changes,
            { ...meta, revision: this.nextRevision() },
            exercise
        )
    }

    /**
     * Invariant 3 after a motion template is removed: the reps goal in effect is turned
     * into a timed goal of about the same work (≈ 3 s per rep), as a new version, so the
     * exercise stays schedulable and the old reps versions stay readable (trial #2, m10).
     */
    convertToTimed(
        base: SetPiece,
        nextId: SetPieceId,
        meta: { validFrom: LocalDate; source: GoalSource; reason?: string },
        exercise: Exercise
    ): Result<SetPiece, ValidationError> {
        const seconds =
            base.target.type === 'time'
                ? base.target.seconds
                : Math.max(
                      10,
                      Math.round((base.target.reps * SECONDS_PER_REP) / 5) * 5
                  )
        return this.revise(
            base,
            nextId,
            { target: { type: 'time', seconds } },
            meta,
            exercise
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
