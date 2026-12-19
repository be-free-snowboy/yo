import type {
    ExerciseId,
    LocalDate,
    Session,
    SetPiece,
    SetPieceId,
    WeekPlan,
} from '@yo/domain'

/** The three Apple-Fitness-style rings (spec "링 정의"). Ratios may exceed 1. */
export interface Rings {
    /** Red: completed sets ÷ planned sets. */
    readonly volume: number
    /** Green: mean of min(achieved/target, 1) over performed sets (ADR 0007). */
    readonly achievement: number
    /** Blue: trained days ÷ planned days. */
    readonly consistency: number
    readonly plannedSets: number
    readonly completedSets: number
    readonly plannedDays: number
    readonly trainedDays: number
}

export interface DayRings extends Rings {
    readonly date: LocalDate
    /** Trained on a day without a plan: shown as a small star. */
    readonly extra: boolean
    readonly planned: boolean
}

export type GoalLookup = (id: SetPieceId) => SetPiece | undefined

/** Whether the exercise was out of the plan that day: archived (G1) or paused for pain (P3). */
export type RetiredLookup = (exerciseId: ExerciseId, date: LocalDate) => boolean

/**
 * Ring arithmetic for a day or a week from the plan and the sessions. Only sessions
 * with at least one set count as training; minimal sessions count fully (spec).
 */
export class RingCalculator {
    /**
     * @param retired whether an exercise was out of the plan on a given day — archived
     *   by the user (trial #4, G1) or paused for pain (P3): from then on its planned sets
     *   count only where the user still did them, so neither reads as missed sets.
     */
    constructor(
        private readonly goal: GoalLookup,
        private readonly retired: RetiredLookup = () => false
    ) {}

    day(
        date: LocalDate,
        plan: WeekPlan | undefined,
        sessions: readonly Session[]
    ): DayRings {
        const logs = sessions
            .filter((s) => s.date.equals(date))
            .flatMap((s) => s.setLogs)
        const plannedSets =
            plan && plan.contains(date)
                ? this.plannedSetsOn(plan, date, sessions)
                : 0
        const planned = plannedSets > 0
        const trained = logs.length > 0
        return {
            date,
            ...this.rings(
                plannedSets,
                logs,
                planned ? 1 : 0,
                planned && trained ? 1 : 0
            ),
            extra: trained && !planned,
            planned,
        }
    }

    week(plan: WeekPlan, sessions: readonly Session[]): Rings {
        const inWeek = sessions.filter((s) => plan.contains(s.date))
        const logs = inWeek.flatMap((s) => s.setLogs)
        const perDate = plan
            .plannedDates()
            .map((d) => this.plannedSetsOn(plan, d, sessions))
            .filter((sets) => sets > 0)
        const plannedDates = perDate
        const plannedSets = perDate.reduce((sum, sets) => sum + sets, 0)
        const trained = new Set(
            inWeek
                .filter((s) => s.setLogs.length > 0)
                .map((s) => s.date.toString())
        ).size
        // An extra day makes up for a missed planned day, but never pushes past 100 %.
        return this.rings(
            plannedSets,
            logs,
            plannedDates.length,
            Math.min(trained, plannedDates.length)
        )
    }

    /**
     * Rings over any run of days (a calendar row), each day scored against the plan that
     * covers it. Plans need not line up with the row (e.g. Monday plans in a Sunday-start
     * calendar; trial #2, m1).
     */
    span(
        dates: readonly LocalDate[],
        planFor: (date: LocalDate) => WeekPlan | undefined,
        sessions: readonly Session[]
    ): Rings | undefined {
        const keys = new Set(dates.map((d) => d.toString()))
        const inSpan = sessions.filter((s) => keys.has(s.date.toString()))
        let plannedSets = 0
        let plannedDays = 0
        for (const date of dates) {
            const plan = planFor(date)
            const sets =
                plan && plan.contains(date)
                    ? this.plannedSetsOn(plan, date, sessions)
                    : 0
            plannedSets += sets
            if (sets > 0) plannedDays++
        }
        if (plannedDays === 0) return undefined
        const trained = new Set(
            inSpan
                .filter((s) => s.setLogs.length > 0)
                .map((s) => s.date.toString())
        ).size
        return this.rings(
            plannedSets,
            inSpan.flatMap((s) => s.setLogs),
            plannedDays,
            Math.min(trained, plannedDays)
        )
    }

    private plannedSetsOn(
        plan: WeekPlan,
        date: LocalDate,
        sessions: readonly Session[]
    ): number {
        return plan.setPiecesOnDate(date).reduce((sum, id) => {
            const goal = this.goal(id)
            if (!goal) return sum
            if (
                this.retired(goal.exerciseId, date) &&
                !sessions.some(
                    (s) =>
                        s.date.equals(date) &&
                        s.setLogs.some((l) => l.exerciseId === goal.exerciseId)
                )
            )
                return sum
            return sum + goal.sets
        }, 0)
    }

    private rings(
        plannedSets: number,
        logs: readonly Session['setLogs'][number][],
        plannedDays: number,
        trainedDays: number
    ): Rings {
        const ratios = logs.map((l) =>
            l.target > 0 ? Math.min(l.achieved / l.target, 1) : 1
        )
        return {
            volume: plannedSets > 0 ? logs.length / plannedSets : 0,
            achievement:
                ratios.length > 0
                    ? ratios.reduce((s, r) => s + r, 0) / ratios.length
                    : 0,
            consistency: plannedDays > 0 ? trainedDays / plannedDays : 0,
            plannedSets,
            completedSets: logs.length,
            plannedDays,
            trainedDays,
        }
    }
}
