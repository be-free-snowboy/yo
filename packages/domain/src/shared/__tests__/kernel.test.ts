import { describe, expect, it } from 'vitest'
import {
    DomainError,
    InvariantViolation,
    LocalDate,
    PainScore,
    Ratio,
    Rpe,
    SequentialIdGenerator,
    TimeOfDay,
    ValidationError,
    Weekdays,
    asId,
    clamp,
    invariant,
    parseId,
} from '../index'

describe('ids', () => {
    it('validates and brands ids', () => {
        expect(parseId('ex-1').ok).toBe(true)
        expect(parseId('').ok).toBe(false)
        expect(parseId('has space').ok).toBe(false)
        expect(() => asId('bad id')).toThrow(/Invalid id/)
    })

    it('generates deterministic sequential ids', () => {
        const gen = new SequentialIdGenerator()
        expect(gen.next('ex')).toBe('ex-000001')
        expect(gen.next('ses')).toBe('ses-000002')
    })
})

describe('errors', () => {
    it('carries a stable code and the subclass name', () => {
        const e = new ValidationError('x.bad', 'bad x', { a: 1 })
        expect(e).toBeInstanceOf(DomainError)
        expect(e.name).toBe('ValidationError')
        expect(e.code).toBe('x.bad')
        expect(e.details).toEqual({ a: 1 })
    })

    it('invariant throws only when the condition fails', () => {
        expect(() => invariant(true, 'never')).not.toThrow()
        expect(() => invariant(0, 'broken')).toThrow(InvariantViolation)
    })
})

describe('Weekdays', () => {
    it('indexes and wraps', () => {
        expect(Weekdays.index('mon')).toBe(0)
        expect(Weekdays.fromIndex(7)).toBe('mon')
        expect(Weekdays.fromIndex(-1)).toBe('sun')
        expect(Weekdays.fromJsDay(0)).toBe('sun')
        expect(Weekdays.fromJsDay(1)).toBe('mon')
    })

    it('parses, normalizes and orders', () => {
        expect(Weekdays.parse('fri').unwrap()).toBe('fri')
        expect(Weekdays.parse('friday').ok).toBe(false)
        expect(Weekdays.normalize(['sun', 'mon', 'sun', 'wed'])).toEqual([
            'mon',
            'wed',
            'sun',
        ])
        expect(Weekdays.ordered('sun')).toEqual([
            'sun',
            'mon',
            'tue',
            'wed',
            'thu',
            'fri',
            'sat',
        ])
    })
})

describe('LocalDate', () => {
    it('parses valid dates and rejects impossible ones', () => {
        expect(LocalDate.parse('2026-12-19').unwrap().toString()).toBe(
            '2026-12-19'
        )
        expect(LocalDate.parse('2026-02-30').ok).toBe(false)
        expect(LocalDate.parse('2026-2-3').ok).toBe(false)
        expect(LocalDate.parse('2028-02-29').ok).toBe(true)
    })

    it('does day arithmetic across month, year and DST boundaries', () => {
        const d = LocalDate.of('2026-12-31')
        expect(d.addDays(1).toString()).toBe('2027-01-01')
        expect(LocalDate.of('2026-03-28').addDays(2).toString()).toBe(
            '2026-03-30'
        )
        expect(d.daysUntil(LocalDate.of('2027-01-07'))).toBe(7)
        expect(JSON.stringify({ d })).toBe('{"d":"2026-12-31"}')
    })

    it('knows weekdays and week starts', () => {
        const sat = LocalDate.of('2026-12-19')
        expect(sat.weekday()).toBe('sat')
        expect(LocalDate.of('1970-01-01').weekday()).toBe('thu')
        expect(sat.startOfWeek('mon').toString()).toBe('2026-12-14')
        expect(sat.startOfWeek('sun').toString()).toBe('2026-12-13')
        expect(LocalDate.of('2026-12-14').startOfWeek('mon').toString()).toBe(
            '2026-12-14'
        )
    })

    it('exposes calendar fields', () => {
        const d = LocalDate.of('2028-02-10')
        expect([d.year(), d.month(), d.dayOfMonth(), d.daysInMonth()]).toEqual([
            2028, 2, 10, 29,
        ])
        expect(d.startOfMonth().toString()).toBe('2028-02-01')
    })

    it('converts instants with an offset', () => {
        const instant = Date.UTC(2026, 11, 19, 16, 0) // 16:00 UTC
        expect(LocalDate.fromInstant(instant, 0).toString()).toBe('2026-12-19')
        expect(LocalDate.fromInstant(instant, 9 * 60).toString()).toBe(
            '2026-12-20'
        )
        expect(
            LocalDate.fromInstant(Date.UTC(2026, 11, 19, 2), -5 * 60).toString()
        ).toBe('2026-12-18')
    })

    it('compares', () => {
        const a = LocalDate.of('2026-01-01')
        const b = LocalDate.of('2026-01-02')
        expect(a.compare(b)).toBe(-1)
        expect(b.compare(a)).toBe(1)
        expect(a.equals(LocalDate.fromEpochDay(a.toEpochDay()))).toBe(true)
        expect(a.isBefore(b) && b.isAfter(a)).toBe(true)
        expect(a.isWithin(a, b) && !b.addDays(1).isWithin(a, b)).toBe(true)
        expect(() => LocalDate.fromEpochDay(1.5)).toThrow(RangeError)
    })
})

describe('bounded values', () => {
    it('validates ranges', () => {
        expect(Rpe.parse(8).ok).toBe(true)
        expect(Rpe.parse(0).ok).toBe(false)
        expect(Rpe.parse(7.5).ok).toBe(false)
        expect(PainScore.of(0)).toBe(0)
        expect(PainScore.parse(11).ok).toBe(false)
        expect(Ratio.of(0.5)).toBe(0.5)
        expect(Ratio.parse(Number.NaN).ok).toBe(false)
        expect(Rpe.min).toBe(1)
        expect(Rpe.max).toBe(10)
    })

    it('parses times of day', () => {
        const t = TimeOfDay.of('19:05')
        expect(t.minutesOfDay()).toBe(19 * 60 + 5)
        expect(t.toString()).toBe('19:05')
        expect(JSON.stringify(t)).toBe('"19:05"')
        expect(TimeOfDay.parse('24:00').ok).toBe(false)
        expect(TimeOfDay.parse('7:00').ok).toBe(false)
    })

    it('clamps', () => {
        expect(clamp(5, 0, 3)).toBe(3)
        expect(clamp(-1, 0, 3)).toBe(0)
        expect(clamp(2, 0, 3)).toBe(2)
    })
})
