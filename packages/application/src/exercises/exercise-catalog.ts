import {
    Exercise,
    Result,
    SetPiece,
    type Clock,
    type IdGenerator,
    type Modality,
    type SetPiece as Goal,
} from '@yo/domain'
import type { Repositories, UnitOfWork } from '../ports/repositories'
import { PendingExercises } from '../shared/pending-exercises'
import { transact } from '../shared/transaction'
import type { Outcome, UseCase } from '../shared/use-case'

export interface ExerciseSummary {
    readonly exercise: Exercise
    /** The goal in effect today (absent for an exercise without one). */
    readonly goal?: Goal
    readonly hasTemplate: boolean
    /** Its template is a library starter that still needs the 5-rep trial. */
    readonly needsTrial: boolean
}

/** "운동 목록": icon grid with each exercise's current goal and template status. */
export class ListExercises implements UseCase<
    void,
    readonly ExerciseSummary[]
> {
    constructor(
        private readonly deps: {
            readonly repos: Pick<
                Repositories,
                'exercises' | 'setPieces' | 'templates'
            >
            readonly clock: Clock
        }
    ) {}

    async execute(): Outcome<readonly ExerciseSummary[]> {
        const { repos, clock } = this.deps
        const today = clock.today()
        const out: ExerciseSummary[] = []
        for (const exercise of await repos.exercises.list()) {
            const history = await repos.setPieces.historyFor(exercise.id)
            const goal = history.currentAt(today) ?? history.latest()
            const template = exercise.motionTemplateId
                ? await repos.templates.get(exercise.motionTemplateId)
                : undefined
            out.push({
                exercise,
                ...(goal ? { goal } : {}),
                hasTemplate: template !== undefined,
                needsTrial: template?.isStarter() ?? false,
            })
        }
        return Result.ok(out)
    }
}

export interface NewExerciseInput {
    readonly name: string
    readonly icon: string
    readonly modality: Modality
    readonly muscles: readonly {
        readonly group: string
        readonly weight: number
    }[]
    readonly equipment?: readonly string[]
    /** A new exercise starts on the timer; a motion template can be recorded later. */
    readonly goal: {
        readonly sets: number
        readonly seconds: number
        readonly restSec: number
    }
}

/**
 * "운동 등록": + → name and icon → a timer exercise with its first (time) goal. Reps
 * goals need a motion template first (invariant 3), recorded with motion enrollment.
 */
export class CreateExercise implements UseCase<
    NewExerciseInput,
    { readonly exercise: Exercise; readonly goal: Goal }
> {
    constructor(
        private readonly deps: {
            readonly uow: UnitOfWork
            readonly clock: Clock
            readonly ids: IdGenerator
        }
    ) {}

    execute(
        input: NewExerciseInput
    ): Outcome<{ readonly exercise: Exercise; readonly goal: Goal }> {
        const { uow, clock, ids } = this.deps
        return transact(uow, async (repos) => {
            const exercise = Exercise.create({
                id: ids.next<'Exercise'>('ex'),
                name: input.name,
                icon: input.icon,
                kind: 'timer',
                modality: input.modality,
                muscles: input.muscles,
                ...(input.equipment ? { equipment: input.equipment } : {}),
            })
            if (!exercise.ok) return Result.err(exercise.error)
            const goal = SetPiece.forTime(
                ids.next<'SetPiece'>('sp'),
                exercise.value,
                input.goal.seconds,
                {
                    sets: input.goal.sets,
                    restSec: input.goal.restSec,
                    validFrom: clock.today(),
                    source: 'user',
                }
            )
            if (!goal.ok) return Result.err(goal.error)
            await repos.exercises.save(exercise.value)
            await repos.setPieces.save(goal.value)
            // It joins next week's plan at the next review (trial #4, E1).
            await PendingExercises.add(repos.settings, exercise.value.id)
            return Result.ok({ exercise: exercise.value, goal: goal.value })
        })
    }
}
