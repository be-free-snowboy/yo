import type { LocalDate, WeekPlan } from '@yo/domain'
import { planOn } from '@yo/coach'
import type { WeekPlanRepository } from '../ports/repositories'

/**
 * The plan that governs a date: the active plan of its week, else the archived one
 * (a week whose review was accepted early keeps its own plan; proposals never count).
 */
export async function planFor(
    plans: Pick<WeekPlanRepository, 'between'>,
    date: LocalDate
): Promise<WeekPlan | undefined> {
    return planOn(await plans.between(date, date), date)
}
