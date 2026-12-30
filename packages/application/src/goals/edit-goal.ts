import {
    Result,
    type Clock,
    type ExerciseId,
    type IdGenerator,
    type LocalDate,
    type SetPiece,
    type Target,
} from '@yo/domain'
import type { UnitOfWork } from '../ports/repositories'
import { ApplicationError, AppErrors } from '../shared/errors'
import { transact } from '../shared/transaction'
import type { Outcome, UseCase } from '../shared/use-case'

export interface EditGoalInput {
    readonly exerciseId: ExerciseId
    readonly sets?: number
    /** Reps need a motion template (invariant 3); the domain refuses them otherwise. */
    readonly target?: Target
    readonly restSec?: number
    /**
     * When the edit takes effect: today (default) or a later day — e.g. next week's
     * start while reviewing the week, so the weekly review keeps the user's own goal.
     */
    readonly effectiveFrom?: LocalDate
    readonly reason?: string
}

/**
 * The user changes a goal (spec "수락하거나 고칩니다"). Never an overwrite: a new
 * version through `GoalHistory.revise` with `source: 'user'` (invariant 4), so reports
 * can show when and why it changed.
 */
export class EditGoal implements UseCase<EditGoalInput, SetPiece> {
    constructor(
        private readonly deps: {
            readonly uow: UnitOfWork
            readonly clock: Clock
            readonly ids: IdGenerator
        }
    ) {}

    execute(input: EditGoalInput): Outcome<SetPiece> {
        const { uow, clock, ids } = this.deps
        return transact<SetPiece>(uow, async (repos) => {
            const exercise = await repos.exercises.get(input.exerciseId)
            if (!exercise)
                return Result.err(
                    AppErrors.notFound('exercise', input.exerciseId)
                )
            const today = clock.today()
            const from = input.effectiveFrom ?? today
            if (from.isBefore(today))
                return Result.err(
                    new ApplicationError(
                        'goal.past',
                        'A goal change cannot start in the past'
                    )
                )
            const history = await repos.setPieces.historyFor(exercise.id)
            const base = history.currentAt(from) ?? history.latest()
            if (!base)
                return Result.err(
                    new ApplicationError(
                        'goal.none',
                        'This exercise has no goal to change'
                    )
                )
            const revised = history.revise(
                base,
                ids.next<'SetPiece'>('sp'),
                {
                    ...(input.sets !== undefined ? { sets: input.sets } : {}),
                    ...(input.target !== undefined
                        ? { target: input.target }
                        : {}),
                    ...(input.restSec !== undefined
                        ? { restSec: input.restSec }
                        : {}),
                },
                {
                    validFrom: base.validFrom.isAfter(from)
                        ? base.validFrom
                        : from,
                    source: 'user',
                    reason: input.reason ?? '직접 바꾼 목표예요.',
                },
                exercise
            )
            if (!revised.ok) return Result.err(revised.error)
            if (revised.value.sameGoalAs(base))
                return Result.err(
                    new ApplicationError(
                        'goal.unchanged',
                        'The goal is the same as before'
                    )
                )
            await repos.setPieces.save(revised.value)
            return Result.ok(revised.value)
        })
    }
}
