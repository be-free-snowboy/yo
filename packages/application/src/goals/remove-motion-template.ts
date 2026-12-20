import {
    Result,
    type Clock,
    type Exercise,
    type ExerciseId,
    type IdGenerator,
    type SetPiece,
} from '@yo/domain'
import type { UnitOfWork } from '../ports/repositories'
import { ApplicationError, AppErrors } from '../shared/errors'
import { transact } from '../shared/transaction'
import type { Outcome, UseCase } from '../shared/use-case'

const REASON = '동작 등록을 지워서 시간 목표로 바꿨어요.'

/**
 * Removes an exercise's motion template: it goes back to the timer, and every reps goal
 * still in effect (today's and any later version) becomes a timed goal of about the same
 * work through `GoalHistory.convertToTimed` (invariants 3 and 4). Old reps versions and
 * template versions stay for the reports.
 */
export class RemoveMotionTemplate implements UseCase<
    { readonly exerciseId: ExerciseId },
    { readonly exercise: Exercise; readonly converted: readonly SetPiece[] }
> {
    constructor(
        private readonly deps: {
            readonly uow: UnitOfWork
            readonly clock: Clock
            readonly ids: IdGenerator
        }
    ) {}

    execute(input: {
        readonly exerciseId: ExerciseId
    }): Outcome<{ exercise: Exercise; converted: readonly SetPiece[] }> {
        const { uow, clock, ids } = this.deps
        return transact(uow, async (repos) => {
            const exercise = await repos.exercises.get(input.exerciseId)
            if (!exercise)
                return Result.err(
                    AppErrors.notFound('exercise', input.exerciseId)
                )
            if (!exercise.isMotionCapable())
                return Result.err(
                    new ApplicationError(
                        'goal.no_template',
                        'This exercise has no motion template'
                    )
                )
            const timer = exercise.withoutMotionTemplate()
            await repos.exercises.save(timer)
            const today = clock.today()
            let history = await repos.setPieces.historyFor(exercise.id)
            const current = history.currentAt(today)
            const affected = [
                ...(current ? [current] : []),
                ...history.all().filter((v) => v.validFrom.isAfter(today)),
            ].filter((v) => v.target.type === 'reps')
            const converted: SetPiece[] = []
            for (const base of affected) {
                const next = history.convertToTimed(
                    base,
                    ids.next<'SetPiece'>('sp'),
                    {
                        validFrom: base.validFrom.isAfter(today)
                            ? base.validFrom
                            : today,
                        source: 'rule',
                        reason: REASON,
                    },
                    timer
                )
                if (!next.ok) return Result.err(next.error)
                await repos.setPieces.save(next.value)
                history = history.append(next.value)
                converted.push(next.value)
            }
            return Result.ok({ exercise: timer, converted })
        })
    }
}
