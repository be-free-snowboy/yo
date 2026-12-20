import type { ExerciseId, GoalHistory, LocalDate, Session } from '@yo/domain'
import { theilSen, type TrendLine } from '../progression/theil-sen'

export interface TrendWeek {
    readonly weekStart: LocalDate
    /** Σ achieved (reps or seconds). */
    readonly volume: number
    /** The goal changed this week (marker on the chart). */
    readonly goalChanged: boolean
    /** Mean range of motion of camera-counted sets (rehab progress), if any. */
    readonly range?: number
}

export interface ExerciseTrend {
    readonly exerciseId: ExerciseId
    readonly weeks: readonly TrendWeek[]
    /** Robust trend over trained weeks; absent with fewer than two. */
    readonly line?: TrendLine
}

/** Weekly volume line with a Theil–Sen trend and goal-change markers (spec "통계"). */
export class ExerciseTrendBuilder {
    build(
        exerciseId: ExerciseId,
        lastWeekStart: LocalDate,
        count: number,
        sessions: readonly Session[],
        history?: GoalHistory
    ): ExerciseTrend {
        const weeks: TrendWeek[] = []
        for (let i = count - 1; i >= 0; i--) {
            const start = lastWeekStart.addDays(-7 * i)
            const end = start.addDays(6)
            const logs = sessions
                .filter((s) => s.date.isWithin(start, end))
                .flatMap((s) =>
                    s.setLogs.filter((l) => l.exerciseId === exerciseId)
                )
            const ranges = logs.flatMap((l) =>
                l.countedBy === 'camera' && l.range !== undefined
                    ? [l.range]
                    : []
            )
            weeks.push({
                weekStart: start,
                volume: logs.reduce((s, l) => s + l.achieved, 0),
                goalChanged: history
                    ? history.changesBetween(start, end).length > 0
                    : false,
                ...(ranges.length > 0
                    ? {
                          range:
                              ranges.reduce((s, r) => s + r, 0) / ranges.length,
                      }
                    : {}),
            })
        }
        const points = weeks.flatMap((w, x) =>
            w.volume > 0 ? [{ x, y: w.volume }] : []
        )
        const line = theilSen(points)
        return { exerciseId, weeks, ...(line ? { line } : {}) }
    }
}
