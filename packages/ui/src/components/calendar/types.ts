import type { Weekday } from '../../geometry/calendar'
import type { RingLabels, RingValues } from '../rings/ActivityRings'

/** What a calendar shows for one day. Plain data; the app maps coach reports into it. */
export interface CalendarDayData {
    readonly rings?: RingValues
    /** Unplanned extra workout (marked with a star). */
    readonly extra?: boolean
}

export type CalendarDays = Readonly<Record<string, CalendarDayData>>

export type WeekdayLabels = Readonly<Record<Weekday, string>>

export const DEFAULT_WEEKDAY_LABELS: WeekdayLabels = Object.freeze({
    mon: '월',
    tue: '화',
    wed: '수',
    thu: '목',
    fri: '금',
    sat: '토',
    sun: '일',
})

export interface CalendarLabels {
    readonly rings: RingLabels
    /** Spoken for a starred day. */
    readonly extra: string
    readonly today: string
    /** Spoken date, e.g. `12월 3일`. */
    readonly date: (month: number, day: number) => string
    /** Header of the week-summary column. */
    readonly week: string
    /** Spoken count of changed goals in a week. */
    readonly changedGoals: (count: number) => string
}

export const DEFAULT_CALENDAR_LABELS: CalendarLabels = Object.freeze({
    rings: Object.freeze({
        volume: '볼륨',
        achievement: '달성',
        consistency: '꾸준함',
    }),
    extra: '계획 외 운동',
    today: '오늘',
    date: (month: number, day: number) => `${month}월 ${day}일`,
    week: '주간',
    changedGoals: (count: number) => `목표 변경 ${count}개`,
})
