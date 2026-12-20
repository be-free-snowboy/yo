import { LocalDate, type WeekPlan } from '@yo/domain'
import type { WeekPlanRepository } from '../ports/repositories'

/** The usual window for an unreviewed week (cheap: a handful of rows). */
const LOOKBACK_DAYS = 8 * 7
/** Before the first plan anyone can have: the open lower bound of the full search. */
const EARLIEST = LocalDate.fromEpochDay(0)

/**
 * Which week is waiting for its review (spec "주 마지막 날 … 다음 주 제안"): the latest
 * active plan whose week has reached its last day and whose next week has no active plan
 * yet. Accepting (or keeping) a review archives the plan, so it is reviewed once.
 *
 * A user who was away longer than the usual window is still found (trial #4, C1): the
 * whole history is searched, because otherwise no week is ever due again, today stays
 * empty and the coach goes silent for good.
 */
export class WeeklyReviewSchedule {
    constructor(
        private readonly plans: Pick<WeekPlanRepository, 'between' | 'activeOn'>
    ) {}

    async due(today: LocalDate): Promise<WeekPlan | undefined> {
        const latest =
            (await this.latestEnded(today.addDays(-LOOKBACK_DAYS), today)) ??
            (await this.latestEnded(EARLIEST, today))
        if (!latest) return undefined
        const successor = await this.plans.activeOn(latest.weekStart.addDays(7))
        return successor ? undefined : latest
    }

    private async latestEnded(
        from: LocalDate,
        today: LocalDate
    ): Promise<WeekPlan | undefined> {
        return (await this.plans.between(from, today))
            .filter((p) => p.status === 'active' && !p.weekEnd.isAfter(today))
            .toSorted((a, b) => b.weekStart.compare(a.weekStart))[0]
    }

    async isDue(today: LocalDate): Promise<boolean> {
        return (await this.due(today)) !== undefined
    }
}
