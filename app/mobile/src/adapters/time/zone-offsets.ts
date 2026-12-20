/**
 * UTC offsets of IANA time zones from the platform's time-zone database (`Intl`, which
 * Hermes backs with the OS on iOS and Android). The only place in Yo that does time-zone
 * arithmetic: pure packages receive offsets and instants through ports.
 */
export class ZoneOffsets {
    private readonly formatters = new Map<string, Intl.DateTimeFormat>()

    /** Minutes to add to UTC to get the wall clock in `timeZone` at `instantMs`. */
    offsetMinutes(instantMs: number, timeZone: string): number {
        const parts = this.formatter(timeZone).formatToParts(
            new Date(instantMs)
        )
        const field = (type: Intl.DateTimeFormatPartTypes) =>
            Number(parts.find((p) => p.type === type)?.value ?? Number.NaN)
        // `hourCycle: 'h23'` keeps midnight at 0 (some engines print "24").
        const wallAsUtc = Date.UTC(
            field('year'),
            field('month') - 1,
            field('day'),
            field('hour') % 24,
            field('minute'),
            field('second')
        )
        const flooredInstant = Math.floor(instantMs / 1000) * 1000
        return Math.round((wallAsUtc - flooredInstant) / 60_000)
    }

    /** The device's current IANA zone, e.g. "Asia/Seoul" (UTC when unknown). */
    static deviceTimeZone(): string {
        return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
    }

    private formatter(timeZone: string): Intl.DateTimeFormat {
        let formatter = this.formatters.get(timeZone)
        if (!formatter) {
            formatter = new Intl.DateTimeFormat('en-US', {
                timeZone,
                year: 'numeric',
                month: 'numeric',
                day: 'numeric',
                hour: 'numeric',
                minute: 'numeric',
                second: 'numeric',
                hourCycle: 'h23',
            })
            this.formatters.set(timeZone, formatter)
        }
        return formatter
    }
}
