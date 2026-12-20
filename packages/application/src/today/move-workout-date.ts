import {
    Result,
    type Clock,
    type ExerciseId,
    type LocalDate,
    type PlanId,
    type SetPieceId,
    type WeekPlan,
} from '@yo/domain'
import type { Repositories, UnitOfWork } from '../ports/repositories'
import { ApplicationError } from '../shared/errors'
import { transact } from '../shared/transaction'
import type { Outcome, UseCase } from '../shared/use-case'
import { editableWorkoutDates } from './workout-schedule'

export interface MoveWorkoutDateInput {
    readonly planId: PlanId
    readonly exerciseId?: ExerciseId
    readonly from: LocalDate
    readonly to: LocalDate
}

export interface WorkoutMoveOptions {
    readonly fromDates: readonly LocalDate[]
    readonly toDates: readonly LocalDate[]
}

type Reads = Pick<
    Repositories,
    'plans' | 'sessions' | 'exercises' | 'setPieces'
>

function unavailable() {
    return new ApplicationError(
        'plan.move_unavailable',
        'These dates are no longer available for the workout move'
    )
}

async function loadMoveOptions(
    repos: Reads,
    planId: PlanId,
    today: LocalDate,
    exerciseId?: ExerciseId
): Outcome<
    WorkoutMoveOptions & {
        readonly plan: WeekPlan
        readonly exerciseGoals: ReadonlySet<SetPieceId> | undefined
    }
> {
    const plan = await repos.plans.get(planId)
    if (!plan || plan.status !== 'active' || plan.weekEnd.isBefore(today))
        return Result.err(unavailable())

    if (
        exerciseId &&
        !(await repos.exercises.list()).some(
            (exercise) => exercise.id === exerciseId
        )
    )
        return Result.err(unavailable())
    const exerciseGoals = exerciseId
        ? new Set(
              (await repos.setPieces.historyFor(exerciseId))
                  .all()
                  .map((goal) => goal.id)
          )
        : undefined

    const start = plan.weekStart.isAfter(today) ? plan.weekStart : today
    const [plans, sessions] = await Promise.all([
        repos.plans.between(start, plan.weekEnd),
        repos.sessions.between(start, plan.weekEnd),
    ])
    const started = new Set(
        sessions.map((session) => session.date.toEpochDay())
    )
    const dates = editableWorkoutDates(plan, plans, today, started)
    const hasWorkout = (date: LocalDate) => {
        const pieces = plan.setPiecesOnDate(date)
        return exerciseGoals
            ? pieces.some((id) => exerciseGoals.has(id))
            : pieces.length > 0
    }
    return Result.ok({
        plan,
        exerciseGoals,
        fromDates: dates.filter(hasWorkout),
        toDates: dates.filter((date) => !hasWorkout(date)),
    })
}

export class GetWorkoutMoveOptions implements UseCase<
    PlanId,
    WorkoutMoveOptions
> {
    constructor(
        private readonly deps: { readonly repos: Reads; readonly clock: Clock }
    ) {}

    async execute(
        planId: PlanId,
        exerciseId?: ExerciseId
    ): Outcome<WorkoutMoveOptions> {
        const options = await loadMoveOptions(
            this.deps.repos,
            planId,
            this.deps.clock.today(),
            exerciseId
        )
        if (!options.ok) return Result.err(options.error)
        const { fromDates, toDates } = options.value
        return Result.ok({ fromDates, toDates })
    }
}

/** The save rechecks the same dates offered by the editor in a single transaction. */
export function moveWorkoutDate(
    deps: { readonly uow: UnitOfWork; readonly clock: Clock },
    input: MoveWorkoutDateInput
): Outcome<void> {
    return transact<void>(deps.uow, async (repos) => {
        const options = await loadMoveOptions(
            repos,
            input.planId,
            deps.clock.today(),
            input.exerciseId
        )
        if (!options.ok) return Result.err(options.error)
        const { plan, fromDates, toDates, exerciseGoals } = options.value
        if (
            !fromDates.some((date) => date.equals(input.from)) ||
            !toDates.some((date) => date.equals(input.to))
        )
            return Result.err(unavailable())
        const moved = plan.moveWorkout(input.from, input.to, exerciseGoals)
        if (!moved.ok) return Result.err(moved.error)
        await repos.plans.save(moved.value)
        return Result.ok(undefined)
    })
}
