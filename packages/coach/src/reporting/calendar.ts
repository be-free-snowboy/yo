import {
    Weekdays,
    type GoalHistory,
    type LocalDate,
    type Session,
    type Weekday,
    type WeekPlan,
} from '@yo/domain'
import {
    RingCalculator,
    type DayRings,
    type GoalLookup,
    type RetiredLookup,
    type Rings,
} from './rings'

export interface CalendarDay {
    readonly date: LocalDate
    readonly inMonth: boolean
    readonly rings: DayRings
}

export interface CalendarWeek {
    readonly weekStart: LocalDate
    readonly days: readonly CalendarDay[]
    /** The week's big ring; absent when no plan covers the week. */
    readonly rings?: Rings
    /** Exercises whose goal changed that week. */
    readonly changedGoals: number
}

export interface CalendarMonth {
    readonly year: number
    readonly month: number
    readonly weeks: readonly CalendarWeek[]
}

/** Month grid with mini rings per day and a summary per week row (spec "캘린더"). */
export class MonthCalendarBuilder {
    private readonly rings: RingCalculator

    /** @param retired archived exercises (see `RingCalculator`). */
    constructor(goal: GoalLookup, retired: RetiredLookup = () => false) {
        this.rings = new RingCalculator(goal, retired)
    }

    build(
        anyDay: LocalDate,
        weekStartsOn: Weekday,
        plans: readonly WeekPlan[],
        sessions: readonly Session[],
        histories: Iterable<GoalHistory>
    ): CalendarMonth {
        const first = anyDay.startOfMonth()
        const last = first.addDays(first.daysInMonth() - 1)
        const historyList = [...histories]
        const planFor = (date: LocalDate) => planOn(plans, date)
        const weeks: CalendarWeek[] = []
        for (
            let start = first.startOfWeek(weekStartsOn);
            !start.isAfter(last);
            start = start.addDays(7)
        ) {
            const end = start.addDays(6)
            const dates = Array.from({ length: 7 }, (_, i) => start.addDays(i))
            const days = dates.map((date) => ({
                date,
                inMonth:
                    date.month() === first.month() &&
                    date.year() === first.year(),
                rings: this.rings.day(date, planFor(date), sessions),
            }))
            const rings = this.rings.span(dates, planFor, sessions)
            const changedGoals = historyList.filter(
                (h) => h.changesBetween(start, end).length > 0
            ).length
            weeks.push({
                weekStart: start,
                days,
                ...(rings ? { rings } : {}),
                changedGoals,
            })
        }
        return { year: first.year(), month: first.month(), weeks }
    }
}

/** The plan that applies to a date: active first, then archived; proposals never count. */
export function planOn(
    plans: readonly WeekPlan[],
    date: LocalDate
): WeekPlan | undefined {
    const covering = plans.filter(
        (p) => p.contains(date) && p.status !== 'proposed'
    )
    return covering.find((p) => p.status === 'active') ?? covering[0]
}

export const weekdayHeaders = (weekStartsOn: Weekday): string[] =>
    Weekdays.ordered(weekStartsOn).map(
        (d) =>
            ({
                mon: '월',
                tue: '화',
                wed: '수',
                thu: '목',
                fri: '금',
                sat: '토',
                sun: '일',
            })[d]
    )
