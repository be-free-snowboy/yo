import type { LocalDate, WeekPlan } from '@yo/domain'
import type { WeekPlanRepository } from '../ports/repositories'

/** How far back an unreviewed week is still looked for. */
const LOOKBACK_DAYS = 8 * 7

/**
 * Which week is waiting for its review (spec "주 마지막 날 … 다음 주 제안"): the latest
 * active plan whose week has reached its last day and whose next week has no active plan
 * yet. Accepting (or keeping) a review archives the plan, so it is reviewed once.
 */
export class WeeklyReviewSchedule {
    constructor(
        private readonly plans: Pick<WeekPlanRepository, 'between' | 'activeOn'>
    ) {}

    async due(today: LocalDate): Promise<WeekPlan | undefined> {
        const candidates = (
            await this.plans.between(today.addDays(-LOOKBACK_DAYS), today)
        )
            .filter((p) => p.status === 'active' && !p.weekEnd.isAfter(today))
            .toSorted((a, b) => b.weekStart.compare(a.weekStart))
        const latest = candidates[0]
        if (!latest) return undefined
        const successor = await this.plans.activeOn(latest.weekStart.addDays(7))
        return successor ? undefined : latest
    }

    async isDue(today: LocalDate): Promise<boolean> {
        return (await this.due(today)) !== undefined
    }
}
