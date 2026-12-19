import type { LocalTimeResolver } from '@yo/application'
import type { LocalDate, TimeOfDay } from '@yo/domain'
import { ZoneOffsets } from './zone-offsets'

const MINUTE = 60_000
const DAY = 86_400_000

/**
 * Local wall-clock time in an IANA zone → instant, with the platform's time-zone
 * database (the `LocalTimeResolver` contract):
 *
 * - a time inside a spring-forward gap (02:30 on a DST start) moves forward by the gap;
 * - an ambiguous time (01:30 on a DST end) takes its first occurrence.
 *
 * Offsets are probed a day before and after the wall time — any transition lies between
 * them — and a candidate instant is valid when the zone's offset at that instant is the
 * one it was computed with.
 */
export class IntlLocalTimeResolver implements LocalTimeResolver {
    constructor(private readonly zones: ZoneOffsets = new ZoneOffsets()) {}

    instantOf(date: LocalDate, time: TimeOfDay, timeZone: string): number {
        const wallAsUtc = date.toEpochDay() * DAY + time.minutesOfDay() * MINUTE
        const before = this.zones.offsetMinutes(wallAsUtc - DAY, timeZone)
        const after = this.zones.offsetMinutes(wallAsUtc + DAY, timeZone)
        const valid = [...new Set([before, after])]
            .map((offset) => wallAsUtc - offset * MINUTE)
            .filter(
                (instant) =>
                    wallAsUtc - instant ===
                    this.zones.offsetMinutes(instant, timeZone) * MINUTE
            )
        if (valid.length > 0) return Math.min(...valid)
        // A gap: the pre-transition offset lands after the gap, i.e. moved forward.
        return wallAsUtc - before * MINUTE
    }
}
