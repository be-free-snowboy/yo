import { Result } from '../shared/result'
import { ValidationError } from '../shared/errors'
import type { ExerciseId, SetPieceId } from '../shared/ids'
import type { LocalDate } from '../shared/local-date'
import type { Exercise, MotionCapableExercise } from './exercise'

export interface TimeTarget {
    readonly type: 'time'
    readonly seconds: number
}
export interface RepsTarget {
    readonly type: 'reps'
    readonly reps: number
}
export type Target = TimeTarget | RepsTarget

/** Who set a goal version. */
export type GoalSource = 'user' | 'rule' | 'ai'

export interface SetPieceProps {
    readonly id: SetPieceId
    readonly exerciseId: ExerciseId
    /** 1 for an exercise's first goal, +1 per revision; orders same-day versions. */
    readonly revision: number
    /** The version this one replaces (absent for the first goal). */
    readonly supersedes?: SetPieceId
    readonly sets: number
    readonly target: Target
    readonly restSec: number
    readonly validFrom: LocalDate
    readonly source: GoalSource
    readonly reason?: string
}

export interface SetPieceShape {
    readonly sets: number
    readonly restSec: number
    readonly validFrom: LocalDate
    readonly source: GoalSource
    readonly reason?: string
}

export const SET_PIECE_LIMITS = Object.freeze({
    sets: { min: 1, max: 10 },
    reps: { min: 1, max: 200 },
    seconds: { min: 5, max: 3600 },
    restSec: { min: 0, max: 600 },
    reasonMax: 120,
})

export const Targets = {
    amount(target: Target): number {
        return target.type === 'reps' ? target.reps : target.seconds
    },
    withAmount<T extends Target>(target: T, amount: number): T {
        return (
            target.type === 'reps'
                ? { type: 'reps', reps: amount }
                : { type: 'time', seconds: amount }
        ) as T
    },
    equals(a: Target, b: Target): boolean {
        return a.type === b.type && Targets.amount(a) === Targets.amount(b)
    },
    describe(target: Target): string {
        return target.type === 'reps'
            ? `${target.reps}회`
            : `${target.seconds}초`
    },
} as const

/**
 * The goal for one exercise: sets × (time or reps) with rest. Versions are immutable;
 * `revise` produces the next version (Yo invariant 4).
 *
 * Repetition targets can only be created through `forReps`, which demands a
 * `MotionCapableExercise` — the compiler rejects reps for timer exercises
 * (Yo invariant 3).
 */
export class SetPiece implements SetPieceProps {
    declare readonly id: SetPieceId
    declare readonly exerciseId: ExerciseId
    declare readonly revision: number
    declare readonly supersedes?: SetPieceId
    declare readonly sets: number
    declare readonly target: Target
    declare readonly restSec: number
    declare readonly validFrom: LocalDate
    declare readonly source: GoalSource
    declare readonly reason?: string

    private constructor(props: SetPieceProps) {
        Object.assign(this, props)
        Object.freeze(this)
    }

    static forTime(
        id: SetPieceId,
        exercise: Exercise,
        seconds: number,
        shape: SetPieceShape
    ): Result<SetPiece, ValidationError> {
        return SetPiece.build({
            id,
            exerciseId: exercise.id,
            target: { type: 'time', seconds },
            ...shape,
            revision: 1,
        })
    }

    static forReps(
        id: SetPieceId,
        exercise: MotionCapableExercise,
        reps: number,
        shape: SetPieceShape
    ): Result<SetPiece, ValidationError> {
        return SetPiece.build({
            id,
            exerciseId: exercise.id,
            target: { type: 'reps', reps },
            ...shape,
            revision: 1,
        })
    }

    /**
     * Rehydrates a stored goal version exactly as it was recorded. Invariant 3 is a rule
     * about *creating* goals: a historical reps version stays readable even if the
     * exercise later lost its motion template (history is never rewritten —
     * invariant 4). Use `isCompatibleWith` before scheduling a goal.
     */
    static restore(
        props: SetPieceProps,
        exercise: Exercise
    ): Result<SetPiece, ValidationError> {
        if (props.exerciseId !== exercise.id) {
            return Result.err(
                new ValidationError(
                    'set_piece.exercise_mismatch',
                    'Set piece belongs to another exercise'
                )
            )
        }
        return SetPiece.build(props)
    }

    /** Whether this goal can be trained with the exercise as it is now (invariant 3). */
    isCompatibleWith(exercise: Exercise): boolean {
        return (
            exercise.id === this.exerciseId &&
            (this.target.type === 'time' || exercise.isMotionCapable())
        )
    }

    get amount(): number {
        return Targets.amount(this.target)
    }

    /** Next version. Changing to reps requires a motion-capable exercise. */
    revise(
        nextId: SetPieceId,
        changes: { sets?: number; target?: Target; restSec?: number },
        meta: {
            validFrom: LocalDate
            source: GoalSource
            reason?: string
            /**
             * Revision number to stamp. Defaults to the parent's + 1, which is only right
             * for a linear chain: use `GoalHistory.revise`, which takes it from the whole
             * history (trial #2, M11).
             */
            revision?: number
        },
        exercise: Exercise
    ): Result<SetPiece, ValidationError> {
        if (exercise.id !== this.exerciseId) {
            return Result.err(
                new ValidationError(
                    'set_piece.exercise_mismatch',
                    'Set piece belongs to another exercise'
                )
            )
        }
        if (meta.validFrom.isBefore(this.validFrom)) {
            return Result.err(
                new ValidationError(
                    'set_piece.valid_from',
                    'A revision cannot start before the version it replaces'
                )
            )
        }
        const target = changes.target ?? this.target
        if (target.type === 'reps' && !exercise.isMotionCapable())
            return Result.err(repsNeedTemplate())
        if (meta.revision !== undefined && meta.revision <= this.revision) {
            return Result.err(
                new ValidationError(
                    'set_piece.revision',
                    'A revision must be newer than the version it replaces'
                )
            )
        }
        if (nextId === this.id) {
            return Result.err(
                new ValidationError(
                    'set_piece.same_id',
                    'A revision needs a new id'
                )
            )
        }
        return SetPiece.build({
            id: nextId,
            exerciseId: this.exerciseId,
            revision: meta.revision ?? this.revision + 1,
            supersedes: this.id,
            sets: changes.sets ?? this.sets,
            target,
            restSec: changes.restSec ?? this.restSec,
            validFrom: meta.validFrom,
            source: meta.source,
            ...(meta.reason !== undefined ? { reason: meta.reason } : {}),
        })
    }

    /** Same goal values (ignores id, provenance and validity). */
    sameGoalAs(other: SetPiece): boolean {
        return (
            this.exerciseId === other.exerciseId &&
            this.sets === other.sets &&
            this.restSec === other.restSec &&
            Targets.equals(this.target, other.target)
        )
    }

    /** Planned work volume: sets × amount (reps or seconds). */
    volume(): number {
        return this.sets * this.amount
    }

    toProps(): SetPieceProps {
        return {
            id: this.id,
            exerciseId: this.exerciseId,
            revision: this.revision,
            ...(this.supersedes !== undefined
                ? { supersedes: this.supersedes }
                : {}),
            sets: this.sets,
            target: this.target,
            restSec: this.restSec,
            validFrom: this.validFrom,
            source: this.source,
            ...(this.reason !== undefined ? { reason: this.reason } : {}),
        }
    }

    private static build(
        props: SetPieceProps
    ): Result<SetPiece, ValidationError> {
        const L = SET_PIECE_LIMITS
        if (!Number.isInteger(props.revision) || props.revision < 1) {
            return Result.err(
                new ValidationError(
                    'set_piece.revision',
                    'revision must be a positive integer'
                )
            )
        }
        if ((props.revision === 1) !== (props.supersedes === undefined)) {
            return Result.err(
                new ValidationError(
                    'set_piece.supersedes',
                    'Only a first version (revision 1) may lack supersedes'
                )
            )
        }
        if (props.target.type !== 'reps' && props.target.type !== 'time') {
            return Result.err(
                new ValidationError('set_piece.target', 'Unknown target type')
            )
        }
        if (!['user', 'rule', 'ai'].includes(props.source)) {
            return Result.err(
                new ValidationError(
                    'set_piece.source',
                    `Unknown goal source "${props.source}"`
                )
            )
        }
        if (!inRange(props.sets, L.sets)) {
            return Result.err(
                new ValidationError(
                    'set_piece.sets',
                    `sets must be an integer in [${L.sets.min}, ${L.sets.max}]`
                )
            )
        }
        const amountLimits = props.target.type === 'reps' ? L.reps : L.seconds
        if (!inRange(Targets.amount(props.target), amountLimits)) {
            return Result.err(
                new ValidationError(
                    `set_piece.${props.target.type}`,
                    `${props.target.type} must be an integer in [${amountLimits.min}, ${amountLimits.max}]`
                )
            )
        }
        if (!inRange(props.restSec, L.restSec)) {
            return Result.err(
                new ValidationError(
                    'set_piece.rest',
                    `restSec must be an integer in [${L.restSec.min}, ${L.restSec.max}]`
                )
            )
        }
        const { reason: rawReason, ...rest } = props
        const reason = rawReason?.trim()
        if (reason !== undefined && reason.length > L.reasonMax) {
            return Result.err(
                new ValidationError(
                    'set_piece.reason',
                    `reason must be at most ${L.reasonMax} characters`
                )
            )
        }
        return Result.ok(
            new SetPiece({
                ...rest,
                target: Object.freeze({ ...props.target }),
                ...(reason ? { reason } : {}),
            })
        )
    }
}

function inRange(value: number, range: { min: number; max: number }): boolean {
    return Number.isInteger(value) && value >= range.min && value <= range.max
}

function repsNeedTemplate(): ValidationError {
    return new ValidationError(
        'set_piece.reps_need_template',
        'Repetition targets require an exercise with a motion template'
    )
}
