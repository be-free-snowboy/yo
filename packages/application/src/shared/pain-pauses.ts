import { planOn } from '@yo/coach'
import type { ExerciseId, LocalDate, Session, WeekPlan } from '@yo/domain'
import type { RetiredOn } from './retired-exercises'

/**
 * Pain always wins (P3): an exercise whose latest session in a plan week was red for it
 * is held back for the rest of that week, before the weekly review takes it out ("통증
 * 때문에 이번 주는 쉬어요"; trial #4, F1).
 *
 * The week before counts too (final trial, F1): a red that arrived after this week was
 * planned — the next-morning answer to a workout on the last day, or a workout after the
 * review was decided — holds the exercise back as well. A red the review knew about
 * never leaves the exercise in the plan, so only such late reds can match.
 *
 * The same answer feeds the rings: from that day on, the paused exercise's planned sets
 * count only where the user still did them, like an archived exercise's (G1), so a pause
 * the coach made never reads as a missed set.
 */
export const PainPauses = {
    /**
     * Exercises held back on `date`: red in their latest session from the week before
     * `plan`'s up to `date` (`sessions` must reach back that far: `windowStart`).
     */
    on(
        plan: Pick<WeekPlan, 'weekStart'>,
        date: LocalDate,
        sessions: readonly Session[]
    ): Set<ExerciseId> {
        const latest = new Map<ExerciseId, Session>()
        const from = PainPauses.windowStart(plan)
        const inWeek = sessions
            .filter((s) => !s.date.isBefore(from) && !s.date.isAfter(date))
            .toSorted(
                (a, b) => a.date.compare(b.date) || a.startedAt - b.startedAt
            )
        for (const session of inWeek)
            for (const log of session.setLogs)
                latest.set(log.exerciseId, session)
        const out = new Set<ExerciseId>()
        for (const [id, session] of latest)
            if (session.lightFor(id) === 'red') out.add(id)
        return out
    },

    /** The first day whose sessions `on` reads for `plan`: the week before it. */
    windowStart(plan: Pick<WeekPlan, 'weekStart'>): LocalDate {
        return plan.weekStart.addDays(-7)
    },

    /** The predicate for `RingCalculator`, each day judged in the plan that covers it. */
    predicate(
        plans: readonly WeekPlan[],
        sessions: readonly Session[]
    ): RetiredOn {
        return (id, date) => {
            const plan = planOn(plans, date)
            return (
                plan !== undefined &&
                PainPauses.on(plan, date, sessions).has(id)
            )
        }
    },
}
