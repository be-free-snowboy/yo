import type {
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

/**
 * Ring arithmetic for a day or a week from the plan and the sessions. Only sessions
 * with at least one set count as training; minimal sessions count fully (spec).
 */
export class RingCalculator {
    constructor(private readonly goal: GoalLookup) {}

    day(
        date: LocalDate,
        plan: WeekPlan | undefined,
        sessions: readonly Session[]
    ): DayRings {
        const logs = sessions
            .filter((s) => s.date.equals(date))
            .flatMap((s) => s.setLogs)
        const plannedSets =
            plan && plan.contains(date) ? this.plannedSetsOn(plan, date) : 0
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
        const plannedDates = plan.plannedDates()
        const plannedSets = plannedDates.reduce(
            (sum, d) => sum + this.plannedSetsOn(plan, d),
            0
        )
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

    private plannedSetsOn(plan: WeekPlan, date: LocalDate): number {
        return plan
            .setPiecesOnDate(date)
            .reduce((sum, id) => sum + (this.goal(id)?.sets ?? 0), 0)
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
