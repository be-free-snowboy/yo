import { LocalDate, TimeOfDay } from '@yo/domain'
import { IntlLocalTimeResolver } from '../time/intl-local-time-resolver'
import { SystemClock } from '../time/system-clock'
import { ZoneOffsets } from '../time/zone-offsets'

const resolver = new IntlLocalTimeResolver()
const at = (date: string, time: string, zone: string) =>
    new Date(
        resolver.instantOf(LocalDate.of(date), TimeOfDay.of(time), zone)
    ).toISOString()

describe('ZoneOffsets', () => {
    const zones = new ZoneOffsets()
    it('reads fixed and DST offsets from the platform database', () => {
        expect(
            zones.offsetMinutes(Date.UTC(2026, 11, 18, 12), 'Asia/Seoul')
        ).toBe(540)
        expect(
            zones.offsetMinutes(Date.UTC(2026, 0, 15, 12), 'America/New_York')
        ).toBe(-300)
        expect(
            zones.offsetMinutes(Date.UTC(2026, 6, 15, 12), 'America/New_York')
        ).toBe(-240)
        expect(
            zones.offsetMinutes(Date.UTC(2026, 6, 15, 12), 'Asia/Kolkata')
        ).toBe(330)
    })
})

describe('IntlLocalTimeResolver', () => {
    it('converts a Seoul wall time (no DST)', () => {
        expect(at('2026-12-18', '19:30', 'Asia/Seoul')).toBe(
            '2026-12-18T10:30:00.000Z'
        )
    })

    it('handles both sides of a DST change', () => {
        expect(at('2026-03-07', '19:30', 'America/New_York')).toBe(
            '2026-03-08T00:30:00.000Z'
        )
        expect(at('2026-03-09', '19:30', 'America/New_York')).toBe(
            '2026-03-09T23:30:00.000Z'
        )
    })

    it('moves a time inside the spring-forward gap forward', () => {
        // 2026-03-08 02:30 does not exist in New York; it becomes 03:30 EDT.
        expect(at('2026-03-08', '02:30', 'America/New_York')).toBe(
            '2026-03-08T07:30:00.000Z'
        )
    })

    it('takes the first occurrence of an ambiguous fall-back time', () => {
        // 2026-11-01 01:30 happens twice; the first is EDT (UTC−4).
        expect(at('2026-11-01', '01:30', 'America/New_York')).toBe(
            '2026-11-01T05:30:00.000Z'
        )
    })
})

describe('SystemClock', () => {
    it('derives today from the device zone, across midnight UTC', () => {
        const instant = Date.UTC(2026, 11, 18, 16, 0) // 01:00 on the 19th in Seoul
        const seoul = new SystemClock(
            new ZoneOffsets(),
            () => 'Asia/Seoul',
            () => instant
        )
        const nyc = new SystemClock(
            new ZoneOffsets(),
            () => 'America/New_York',
            () => instant
        )
        expect(seoul.today().toString()).toBe('2026-12-19')
        expect(nyc.today().toString()).toBe('2026-12-18')
        expect(seoul.now()).toBe(instant)
        expect(nyc.offsetMinutesAt(instant)).toBe(-300)
    })
})
