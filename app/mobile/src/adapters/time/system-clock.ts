import { LocalDate, type Clock } from '@yo/domain'
import { ZoneOffsets } from './zone-offsets'

/**
 * The device wall clock in the device's current time zone. `today()` follows the zone
 * the phone is in now (a trip abroad moves "today" with the user); remaining time is
 * always computed from `now()` (invariant 6), never accumulated.
 */
export class SystemClock implements Clock {
    constructor(
        private readonly zones: ZoneOffsets = new ZoneOffsets(),
        private readonly timeZone: () => string = ZoneOffsets.deviceTimeZone,
        private readonly instant: () => number = Date.now
    ) {}

    now(): number {
        return this.instant()
    }

    today(): LocalDate {
        const now = this.now()
        return LocalDate.fromInstant(now, this.offsetMinutesAt(now))
    }

    offsetMinutesAt(instantMs: number): number {
        return this.zones.offsetMinutes(instantMs, this.timeZone())
    }
}
