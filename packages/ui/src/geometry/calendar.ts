/**
 * Pure calendar maths on ISO date strings (`YYYY-MM-DD`). No `Date`, no time zones:
 * day numbers use Howard Hinnant's civil-from-days algorithm, so a grid is identical
 * on every device and in every test run. `@yo/ui` deliberately does not depend on
 * `@yo/domain`; the app passes plain strings from `LocalDate`.
 */

/** ISO order, matching `@yo/domain`'s `Weekday`. */
export type Weekday = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun'

export const WEEKDAYS: readonly Weekday[] = Object.freeze([
    'mon',
    'tue',
    'wed',
    'thu',
    'fri',
    'sat',
    'sun',
])

export interface CivilDate {
    readonly year: number
    readonly month: number
    readonly day: number
}

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/
const ISO_MONTH = /^(\d{4})-(\d{2})$/

export function isLeapYear(year: number): boolean {
    return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
}

export function daysInMonth(year: number, month: number): number {
    if (month === 2) return isLeapYear(year) ? 29 : 28
    return [4, 6, 9, 11].includes(month) ? 30 : 31
}

/** Parses and validates `YYYY-MM-DD`. Throws `RangeError` on malformed input. */
export function parseIsoDate(iso: string): CivilDate {
    const match = ISO_DATE.exec(iso)
    if (match === null) throw new RangeError(`Invalid ISO date "${iso}"`)
    const year = Number(match[1])
    const month = Number(match[2])
    const day = Number(match[3])
    if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) {
        throw new RangeError(`Invalid ISO date "${iso}"`)
    }
    return { year, month, day }
}

/** Parses and validates `YYYY-MM`. Throws `RangeError` on malformed input. */
export function parseIsoMonth(iso: string): {
    readonly year: number
    readonly month: number
} {
    const match = ISO_MONTH.exec(iso)
    if (match === null) throw new RangeError(`Invalid ISO month "${iso}"`)
    const year = Number(match[1])
    const month = Number(match[2])
    if (month < 1 || month > 12) {
        throw new RangeError(`Invalid ISO month "${iso}"`)
    }
    return { year, month }
}

export function formatIsoDate({ year, month, day }: CivilDate): string {
    return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

/** Days since 1970-01-01 (Hinnant, `days_from_civil`). */
export function toDayNumber({ year, month, day }: CivilDate): number {
    const y = month <= 2 ? year - 1 : year
    const era = Math.floor(y / 400)
    const yoe = y - era * 400
    const mp = (month + 9) % 12
    const doy = Math.floor((153 * mp + 2) / 5) + day - 1
    const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy
    return era * 146097 + doe - 719468
}

/** Inverse of `toDayNumber` (Hinnant, `civil_from_days`). */
export function fromDayNumber(days: number): CivilDate {
    const z = days + 719468
    const era = Math.floor(z / 146097)
    const doe = z - era * 146097
    const yoe = Math.floor(
        (doe -
            Math.floor(doe / 1460) +
            Math.floor(doe / 36524) -
            Math.floor(doe / 146096)) /
            365
    )
    const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100))
    const mp = Math.floor((5 * doy + 2) / 153)
    const day = doy - Math.floor((153 * mp + 2) / 5) + 1
    const month = mp < 10 ? mp + 3 : mp - 9
    const year = yoe + era * 400 + (month <= 2 ? 1 : 0)
    return { year, month, day }
}

export function addDays(iso: string, days: number): string {
    return formatIsoDate(fromDayNumber(toDayNumber(parseIsoDate(iso)) + days))
}

/** Weekday of an ISO date. 1970-01-01 was a Thursday. */
export function weekdayOf(iso: string): Weekday {
    const n = toDayNumber(parseIsoDate(iso))
    const index = (((n + 3) % 7) + 7) % 7 // 0 = Monday
    return WEEKDAYS[index] as Weekday
}

/** The seven weekdays starting at `weekStartsOn`. */
export function weekdayOrder(weekStartsOn: Weekday): readonly Weekday[] {
    const start = WEEKDAYS.indexOf(weekStartsOn)
    if (start < 0) throw new RangeError(`Invalid weekday "${weekStartsOn}"`)
    return WEEKDAYS.map((_, i) => WEEKDAYS[(start + i) % 7] as Weekday)
}

export function startOfWeek(iso: string, weekStartsOn: Weekday): string {
    const offset =
        (WEEKDAYS.indexOf(weekdayOf(iso)) -
            WEEKDAYS.indexOf(weekStartsOn) +
            7) %
        7
    return addDays(iso, -offset)
}

/** The seven ISO dates of the week containing `iso`. */
export function weekDates(
    iso: string,
    weekStartsOn: Weekday
): readonly string[] {
    const start = startOfWeek(iso, weekStartsOn)
    return Array.from({ length: 7 }, (_, i) => addDays(start, i))
}

export interface CalendarCell {
    readonly date: string
    /** Day of month, for display. */
    readonly day: number
    readonly weekday: Weekday
    /** False for leading/trailing days that belong to the neighbouring months. */
    readonly inMonth: boolean
}

export interface CalendarWeek {
    /** ISO date of the first cell; the key for week summaries. */
    readonly start: string
    readonly cells: readonly CalendarCell[]
}

export interface MonthGrid {
    readonly month: string
    readonly weekdays: readonly Weekday[]
    readonly weeks: readonly CalendarWeek[]
}

/**
 * Month grid with only the weeks the month touches (4–6 rows), each a full week of
 * seven cells starting at `weekStartsOn`.
 */
export function buildMonthGrid(
    month: string,
    weekStartsOn: Weekday
): MonthGrid {
    const { year, month: m } = parseIsoMonth(month)
    const first = formatIsoDate({ year, month: m, day: 1 })
    const last = formatIsoDate({ year, month: m, day: daysInMonth(year, m) })
    const order = weekdayOrder(weekStartsOn)
    const weeks: CalendarWeek[] = []
    for (
        let start = startOfWeek(first, weekStartsOn);
        start <= last;
        start = addDays(start, 7)
    ) {
        const cells = order.map((weekday, i) => {
            const date = addDays(start, i)
            const civil = parseIsoDate(date)
            return Object.freeze({
                date,
                day: civil.day,
                weekday,
                inMonth: civil.year === year && civil.month === m,
            })
        })
        weeks.push(Object.freeze({ start, cells: Object.freeze(cells) }))
    }
    return Object.freeze({
        month,
        weekdays: order,
        weeks: Object.freeze(weeks),
    })
}

/** `YYYY-MM` of the month `delta` months away from `month`. */
export function shiftMonth(month: string, delta: number): string {
    const { year, month: m } = parseIsoMonth(month)
    const index = year * 12 + (m - 1) + delta
    const y = Math.floor(index / 12)
    const mm = index - y * 12 + 1
    return `${String(y).padStart(4, '0')}-${String(mm).padStart(2, '0')}`
}
