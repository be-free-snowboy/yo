import type { LocalDate, TimeOfDay } from '@yo/domain'

/**
 * Time and ids come from `@yo/domain` (one definition for every pure package):
 * `Clock` gives the instant, the user's local date and the UTC offset; `IdGenerator`
 * gives fresh branded ids.
 */
export type { Clock, IdGenerator } from '@yo/domain'

/**
 * Converts a local wall-clock time in an IANA time zone into an instant. Implemented
 * with the platform's time-zone database, so daylight-saving gaps and overlaps are
 * resolved there (a time inside a spring-forward gap moves forward; an ambiguous time
 * takes its first occurrence). Pure code never does time-zone arithmetic itself.
 */
export interface LocalTimeResolver {
    instantOf(date: LocalDate, time: TimeOfDay, timeZone: string): number
}
