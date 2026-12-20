import { planOn } from '@yo/coach'
import {
    Result,
    type Clock,
    type LocalDate,
    type PlanId,
    type WeekPlan,
    type Weekday,
} from '@yo/domain'
import type { WeekPlanRepository } from '../ports/repositories'
import type { Outcome, UseCase } from '../shared/use-case'

export interface ScheduledPlan {
    readonly id: PlanId
    readonly weekStart: LocalDate
    readonly days: readonly Weekday[]
    readonly active: boolean
}

export interface WorkoutSchedule {
    readonly current?: ScheduledPlan
    readonly upcoming?: ScheduledPlan
    readonly nextWorkoutDate?: LocalDate
}

function summarize(plan: WeekPlan): ScheduledPlan {
    return {
        id: plan.id,
        weekStart: plan.weekStart,
        days: plan.plannedDates().map((date) => date.weekday()),
        active: plan.status === 'active',
    }
}

export function confirmedWeeksOn(plans: readonly WeekPlan[], date: LocalDate) {
    const current = planOn(plans, date)
    const upcoming = plans.find(
        (plan) =>
            plan.status === 'active' &&
            plan.weekStart.isAfter(current?.weekStart ?? date)
    )
    return { current, upcoming }
}

export function editableWorkoutDates(
    plan: WeekPlan,
    plans: readonly WeekPlan[],
    today: LocalDate,
    startedDays: ReadonlySet<number>
): LocalDate[] {
    if (plan.status !== 'active') return []
    return Array.from({ length: 7 }, (_, offset) =>
        plan.weekStart.addDays(offset)
    ).filter(
        (date) =>
            !date.isBefore(today) &&
            !startedDays.has(date.toEpochDay()) &&
            planOn(plans, date)?.id === plan.id
    )
}

/** Use the effective plan on each date, including when saved weeks overlap. */
export async function readWorkoutSchedule(
    repo: Pick<WeekPlanRepository, 'confirmedFrom'>,
    date: LocalDate
): Promise<WorkoutSchedule> {
    const plans = await repo.confirmedFrom(date)
    const { current, upcoming } = confirmedWeeksOn(plans, date)
    const nextWorkoutDate = plans
        .flatMap((plan) => plan.plannedDates())
        .filter((day) => day.isAfter(date))
        .toSorted((a, b) => a.compare(b))
        .find(
            (day) => (planOn(plans, day)?.setPiecesOnDate(day).length ?? 0) > 0
        )

    return {
        ...(current ? { current: summarize(current) } : {}),
        ...(upcoming ? { upcoming: summarize(upcoming) } : {}),
        ...(nextWorkoutDate ? { nextWorkoutDate } : {}),
    }
}

export class GetWorkoutSchedule implements UseCase<void, WorkoutSchedule> {
    constructor(
        private readonly deps: {
            readonly repos: { readonly plans: WeekPlanRepository }
            readonly clock: Clock
        }
    ) {}

    async execute(): Outcome<WorkoutSchedule> {
        const { repos, clock } = this.deps
        return Result.ok(await readWorkoutSchedule(repos.plans, clock.today()))
    }
}
