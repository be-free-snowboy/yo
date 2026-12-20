import {
    Result,
    WeekPlan,
    type Clock,
    type ExerciseId,
    type PlanId,
    type Weekday,
} from '@yo/domain'
import type { UnitOfWork } from '../ports/repositories'
import { ApplicationError } from '../shared/errors'
import { transact } from '../shared/transaction'
import type { Outcome } from '../shared/use-case'
import { editableWorkoutDates } from '../today/workout-schedule'

export interface ExerciseWeekdayChange {
    readonly day: Weekday
    readonly selected: boolean
}

export interface SetExerciseWeekdaysInput {
    readonly planId: PlanId
    readonly exerciseId: ExerciseId
    readonly changes: readonly ExerciseWeekdayChange[]
}

function unavailable() {
    return new ApplicationError(
        'plan.weekdays_unavailable',
        'The selected workout weekdays are no longer editable'
    )
}

/** Apply the selected exercise's changes as one plan edit and recheck started dates. */
export function setExerciseWeekdays(
    deps: { readonly uow: UnitOfWork; readonly clock: Clock },
    input: SetExerciseWeekdaysInput
): Outcome<void> {
    return transact<void>(deps.uow, async (repos) => {
        const today = deps.clock.today()
        const plan = await repos.plans.get(input.planId)
        if (!plan || plan.status !== 'active' || plan.weekEnd.isBefore(today))
            return Result.err(unavailable())
        const exercise = (await repos.exercises.list()).find(
            (entry) => entry.id === input.exerciseId
        )
        if (!exercise) return Result.err(unavailable())
        const start = plan.weekStart.isAfter(today) ? plan.weekStart : today
        const [plans, sessions, history] = await Promise.all([
            repos.plans.between(start, plan.weekEnd),
            repos.sessions.between(start, plan.weekEnd),
            repos.setPieces.historyFor(exercise.id),
        ])
        const started = new Set(
            sessions.map((session) => session.date.toEpochDay())
        )
        const editable = editableWorkoutDates(plan, plans, today, started)
        const goals = new Set(history.all().map((piece) => piece.id))
        const days = { ...plan.days }
        for (const { day, selected } of input.changes) {
            const date = editable.find((entry) => entry.weekday() === day)
            if (!date) return Result.err(unavailable())
            if (!selected) {
                days[day] = days[day].filter((id) => !goals.has(id))
            } else if (!days[day].some((id) => goals.has(id))) {
                const goal = history.currentAt(date)
                if (!goal?.isCompatibleWith(exercise))
                    return Result.err(unavailable())
                days[day] = [...days[day], goal.id]
            }
        }
        const updated = WeekPlan.create({ ...plan.toProps(), days })
        if (!updated.ok) return Result.err(updated.error)
        await repos.plans.save(updated.value)
        return Result.ok(undefined)
    })
}
