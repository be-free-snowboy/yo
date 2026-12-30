import type { WeekReport } from '@yo/application'
import type { CalendarMonth as CoachMonth } from '@yo/coach'
import type {
    CalendarDays,
    CalendarLabels,
    RingValues,
    WeekSummary,
} from '@yo/ui'
import { ko } from '../copy/ko'

const ringsOf = (r: {
    volume: number
    achievement: number
    consistency: number
}): RingValues => ({
    volume: r.volume,
    achievement: r.achievement,
    consistency: r.consistency,
})

export interface CalendarModel {
    readonly month: string
    readonly days: CalendarDays
    readonly weekSummaries: Readonly<Record<string, WeekSummary>>
}

/** The coach's month (day rings, ★ extra days, week rings and changed goals) as `@yo/ui` props. */
export function toCalendarModel(month: CoachMonth): CalendarModel {
    const days: Record<string, CalendarDays[string]> = {}
    const weeks: Record<string, WeekSummary> = {}
    for (const week of month.weeks) {
        weeks[week.weekStart.toString()] = {
            ...(week.rings ? { rings: ringsOf(week.rings) } : {}),
            changedGoals: week.changedGoals,
        }
        for (const day of week.days) {
            const trained =
                day.rings.trainedDays > 0 || day.rings.completedSets > 0
            if (!day.rings.planned && !trained) continue
            days[day.date.toString()] = {
                rings: ringsOf(day.rings),
                ...(day.rings.extra ? { extra: true } : {}),
            }
        }
    }
    return {
        month: `${month.year}-${String(month.month).padStart(2, '0')}`,
        days,
        weekSummaries: weeks,
    }
}

export const CALENDAR_LABELS: CalendarLabels = {
    rings: ko.rings,
    extra: ko.report.calendarLabels.extra,
    today: ko.report.calendarLabels.today,
    date: (month, day) => `${month}월 ${day}일`,
    week: ko.report.calendarLabels.week,
    changedGoals: ko.report.calendarLabels.changedGoals,
}

export interface WeekReportModel {
    readonly rings?: RingValues
    readonly feedback: readonly string[]
    readonly perExercise: readonly string[]
    readonly recountHints: readonly string[]
    readonly lacking: readonly string[]
}

export function toWeekReportModel(report: WeekReport): WeekReportModel {
    return {
        ...(report.rings ? { rings: ringsOf(report.rings) } : {}),
        feedback: report.feedback?.sentences ?? [],
        perExercise: report.feedback?.perExercise ?? [],
        recountHints: report.feedback?.recountHints ?? [],
        lacking: report.muscleBalance
            .filter((share) => share.lacking)
            .map((share) => ko.muscles[share.group]),
    }
}
