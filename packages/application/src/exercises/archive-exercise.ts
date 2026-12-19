import { Result, type Clock, type ExerciseId } from '@yo/domain'
import type { UnitOfWork } from '../ports/repositories'
import { ApplicationError } from '../shared/errors'
import { PendingExercises } from '../shared/pending-exercises'
import { RetiredExercises } from '../shared/retired-exercises'
import { transact } from '../shared/transaction'
import type { Outcome, UseCase } from '../shared/use-case'

export interface ArchiveExerciseInput {
    readonly exerciseId: ExerciseId
}

/**
 * "운동 보관": the exercise leaves today's program and every list at once, and the next
 * weekly review removes it from the plan with a stated reason. Nothing is deleted: its
 * goals and set logs stay for reports, records and the calendar.
 */
export class ArchiveExercise implements UseCase<ArchiveExerciseInput, void> {
    constructor(
        private readonly deps: {
            readonly uow: UnitOfWork
            readonly clock: Clock
        }
    ) {}

    execute(input: ArchiveExerciseInput): Outcome<void> {
        return transact<void>(this.deps.uow, async (repos) => {
            const active = await repos.exercises.list()
            if (!active.some((e) => e.id === input.exerciseId)) {
                return Result.err(
                    new ApplicationError(
                        'exercise.not_found',
                        'No active exercise with that id'
                    )
                )
            }
            if (active.length === 1) {
                return Result.err(
                    new ApplicationError(
                        'exercise.last',
                        'The last active exercise cannot be archived'
                    )
                )
            }
            await repos.exercises.archive(input.exerciseId)
            await PendingExercises.remove(repos.settings, [input.exerciseId])
            await RetiredExercises.record(
                repos.settings,
                input.exerciseId,
                this.deps.clock.today()
            )
            return Result.ok(undefined)
        })
    }
}
