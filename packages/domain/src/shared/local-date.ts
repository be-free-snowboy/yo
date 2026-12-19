import { Result } from './result'
import { ValidationError } from './errors'
import { Weekdays, type Weekday } from './weekday'

const DAY_MS = 86_400_000
const PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/

/**
 * A calendar date without time or time zone (the user's local day).
 *
 * Internally the number of days since 1970-01-01, so arithmetic is exact and immune
 * to daylight-saving transitions. Converting an instant into a `LocalDate` requires a
 * time zone and therefore happens in a Clock adapter, never here.
 */
export class LocalDate {
    private constructor(private readonly epochDay: number) {
        Object.freeze(this)
    }

    static parse(raw: string): Result<LocalDate, ValidationError> {
        const match = PATTERN.exec(raw)
        if (!match) {
            return Result.err(
                new ValidationError('date.invalid', `Invalid date "${raw}"`)
            )
        }
        const [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])]
        const ms = Date.UTC(y, m - 1, d)
        const check = new Date(ms)
        if (
            check.getUTCFullYear() !== y ||
            check.getUTCMonth() !== m - 1 ||
            check.getUTCDate() !== d
        ) {
            return Result.err(
                new ValidationError('date.invalid', `Invalid date "${raw}"`)
            )
        }
        return Result.ok(new LocalDate(Math.round(ms / DAY_MS)))
    }

    /** For literals known to be valid (tests, fixtures). */
    static of(raw: string): LocalDate {
        return LocalDate.parse(raw).unwrap()
    }

    static fromEpochDay(epochDay: number): LocalDate {
        if (!Number.isInteger(epochDay))
            throw new RangeError(`epochDay must be an integer`)
        return new LocalDate(epochDay)
    }

    /** The calendar date shown by a clock at UTC offset `offsetMinutes` at `instantMs`. */
    static fromInstant(instantMs: number, offsetMinutes: number): LocalDate {
        return new LocalDate(
            Math.floor((instantMs + offsetMinutes * 60_000) / DAY_MS)
        )
    }

    toEpochDay(): number {
        return this.epochDay
    }

    addDays(days: number): LocalDate {
        return new LocalDate(this.epochDay + days)
    }

    daysUntil(other: LocalDate): number {
        return other.epochDay - this.epochDay
    }

    weekday(): Weekday {
        // 1970-01-01 was a Thursday (ISO index 3).
        return Weekdays.fromIndex(this.epochDay + 3)
    }

    /** The first day of the week that contains this date. */
    startOfWeek(weekStartsOn: Weekday): LocalDate {
        const offset =
            (Weekdays.index(this.weekday()) -
                Weekdays.index(weekStartsOn) +
                7) %
            7
        return this.addDays(-offset)
    }

    startOfMonth(): LocalDate {
        return LocalDate.of(`${this.toString().slice(0, 8)}01`)
    }

    year(): number {
        return new Date(this.epochDay * DAY_MS).getUTCFullYear()
    }

    /** 1–12 */
    month(): number {
        return new Date(this.epochDay * DAY_MS).getUTCMonth() + 1
    }

    dayOfMonth(): number {
        return new Date(this.epochDay * DAY_MS).getUTCDate()
    }

    daysInMonth(): number {
        return new Date(Date.UTC(this.year(), this.month(), 0)).getUTCDate()
    }

    compare(other: LocalDate): number {
        return Math.sign(this.epochDay - other.epochDay)
    }

    equals(other: LocalDate): boolean {
        return this.epochDay === other.epochDay
    }

    isBefore(other: LocalDate): boolean {
        return this.epochDay < other.epochDay
    }

    isAfter(other: LocalDate): boolean {
        return this.epochDay > other.epochDay
    }

    /** Inclusive range check. */
    isWithin(start: LocalDate, end: LocalDate): boolean {
        return this.epochDay >= start.epochDay && this.epochDay <= end.epochDay
    }

    toString(): string {
        return new Date(this.epochDay * DAY_MS).toISOString().slice(0, 10)
    }

    toJSON(): string {
        return this.toString()
    }
}
