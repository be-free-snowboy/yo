import { Result } from './result'
import { ValidationError } from './errors'

/** ISO weekday order: Monday first. */
export const WEEKDAYS = [
    'mon',
    'tue',
    'wed',
    'thu',
    'fri',
    'sat',
    'sun',
] as const
export type Weekday = (typeof WEEKDAYS)[number]

export const Weekdays = {
    /** 0 = Monday … 6 = Sunday. */
    index(day: Weekday): number {
        return WEEKDAYS.indexOf(day)
    },
    fromIndex(index: number): Weekday {
        const normalized = ((index % 7) + 7) % 7
        return WEEKDAYS[normalized] as Weekday
    },
    /** From a JavaScript `getUTCDay()` value (0 = Sunday). */
    fromJsDay(jsDay: number): Weekday {
        return Weekdays.fromIndex(jsDay - 1)
    },
    parse(raw: string): Result<Weekday, ValidationError> {
        return (WEEKDAYS as readonly string[]).includes(raw)
            ? Result.ok(raw as Weekday)
            : Result.err(
                  new ValidationError(
                      'weekday.invalid',
                      `Invalid weekday "${raw}"`
                  )
              )
    },
    /** Sorts weekdays in ISO order and removes duplicates. */
    normalize(days: Iterable<Weekday>): Weekday[] {
        const set = new Set(days)
        return WEEKDAYS.filter((d) => set.has(d))
    },
    /** Days of the week starting from `weekStartsOn`. */
    ordered(weekStartsOn: Weekday): Weekday[] {
        const start = Weekdays.index(weekStartsOn)
        return WEEKDAYS.map((_, i) => Weekdays.fromIndex(start + i))
    },
} as const
