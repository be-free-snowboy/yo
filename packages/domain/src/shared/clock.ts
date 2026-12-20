import type { LocalDate } from './local-date'

/**
 * The only way pure code learns the current time. Implemented by the platform
 * (system clock + device time zone) and by tests (manual clock).
 */
export interface Clock {
    /** Milliseconds since the Unix epoch. */
    now(): number
    /** The user's current local calendar date. */
    today(): LocalDate
    /** UTC offset in minutes at `instantMs` in the user's time zone. */
    offsetMinutesAt(instantMs: number): number
}
