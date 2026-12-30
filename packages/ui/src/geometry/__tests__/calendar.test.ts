import {
    addDays,
    buildMonthGrid,
    daysInMonth,
    formatIsoDate,
    fromDayNumber,
    isLeapYear,
    parseIsoDate,
    parseIsoMonth,
    shiftMonth,
    startOfWeek,
    toDayNumber,
    weekDates,
    weekdayOf,
    weekdayOrder,
} from '../calendar'

describe('civil date maths', () => {
    it('knows leap years', () => {
        expect(isLeapYear(2024)).toBe(true)
        expect(isLeapYear(2026)).toBe(false)
        expect(isLeapYear(1900)).toBe(false)
        expect(isLeapYear(2000)).toBe(true)
    })

    it('knows month lengths', () => {
        expect(daysInMonth(2024, 2)).toBe(29)
        expect(daysInMonth(2026, 2)).toBe(28)
        expect(daysInMonth(2026, 4)).toBe(30)
        expect(daysInMonth(2026, 12)).toBe(31)
    })

    it('maps the epoch to day 0 and round-trips', () => {
        expect(toDayNumber({ year: 1970, month: 1, day: 1 })).toBe(0)
        expect(toDayNumber({ year: 2000, month: 3, day: 1 })).toBe(11017)
        for (const n of [-800_000, -1, 0, 59, 11_016, 20_806, 2_000_000]) {
            expect(toDayNumber(fromDayNumber(n))).toBe(n)
        }
    })

    it('parses and formats ISO dates', () => {
        expect(parseIsoDate('2026-12-19')).toEqual({
            year: 2026,
            month: 12,
            day: 19,
        })
        expect(formatIsoDate({ year: 26, month: 1, day: 2 })).toBe('0026-01-02')
    })

    it.each([
        '2026-13-01',
        '2026-02-29',
        '2026-1-01',
        'nope',
        '2026-00-10',
        '2026-04-31',
    ])('rejects %p', (bad) => {
        expect(() => parseIsoDate(bad)).toThrow(RangeError)
    })

    it('parses months and rejects bad ones', () => {
        expect(parseIsoMonth('2026-02')).toEqual({ year: 2026, month: 2 })
        expect(() => parseIsoMonth('2026-13')).toThrow(RangeError)
        expect(() => parseIsoMonth('2026')).toThrow(RangeError)
    })

    it('adds days across month, year and leap boundaries', () => {
        expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
        expect(addDays('2024-02-28', 1)).toBe('2024-02-29')
        expect(addDays('2024-03-01', -1)).toBe('2024-02-29')
        expect(addDays('2026-01-01', -365)).toBe('2025-01-01')
    })

    it('computes weekdays', () => {
        expect(weekdayOf('1970-01-01')).toBe('thu')
        expect(weekdayOf('2026-12-19')).toBe('sat')
        expect(weekdayOf('2026-12-21')).toBe('mon')
        expect(weekdayOf('1969-12-31')).toBe('wed')
    })
})

describe('weeks', () => {
    it('orders weekdays from the start day', () => {
        expect(weekdayOrder('mon')).toEqual([
            'mon',
            'tue',
            'wed',
            'thu',
            'fri',
            'sat',
            'sun',
        ])
        expect(weekdayOrder('sun')).toEqual([
            'sun',
            'mon',
            'tue',
            'wed',
            'thu',
            'fri',
            'sat',
        ])
        expect(() => weekdayOrder('xyz' as never)).toThrow(RangeError)
    })

    it('finds the start of the week', () => {
        expect(startOfWeek('2026-12-19', 'mon')).toBe('2026-12-14')
        expect(startOfWeek('2026-12-19', 'sun')).toBe('2026-12-13')
        expect(startOfWeek('2026-12-14', 'mon')).toBe('2026-12-14')
        expect(startOfWeek('2026-12-19', 'sat')).toBe('2026-12-19')
    })

    it('lists seven dates', () => {
        expect(weekDates('2026-12-31', 'mon')).toEqual([
            '2026-12-28',
            '2026-12-29',
            '2026-12-30',
            '2026-12-31',
            '2027-01-01',
            '2027-01-02',
            '2027-01-03',
        ])
    })
})

describe('buildMonthGrid', () => {
    it('builds December 2026 with Monday weeks', () => {
        const grid = buildMonthGrid('2026-12', 'mon')
        expect(grid.weekdays[0]).toBe('mon')
        expect(grid.weeks).toHaveLength(5)
        expect(grid.weeks[0]?.start).toBe('2026-11-30')
        expect(grid.weeks[0]?.cells[0]).toEqual({
            date: '2026-11-30',
            day: 30,
            weekday: 'mon',
            inMonth: false,
        })
        expect(grid.weeks[0]?.cells[1]?.date).toBe('2026-12-01')
        expect(grid.weeks[4]?.cells[3]).toMatchObject({
            date: '2026-12-31',
            inMonth: true,
        })
        expect(grid.weeks[4]?.cells[6]).toMatchObject({
            date: '2027-01-03',
            inMonth: false,
        })
        const inMonth = grid.weeks
            .flatMap((w) => w.cells)
            .filter((c) => c.inMonth)
        expect(inMonth).toHaveLength(31)
    })

    it('needs only four rows for a February that starts on the week start', () => {
        // 2027-02-01 is a Monday and 2027 is not a leap year.
        expect(buildMonthGrid('2027-02', 'mon').weeks).toHaveLength(4)
    })

    it('needs six rows when the month spills over', () => {
        // 2026-08-01 is a Saturday; Monday weeks need six rows for 31 days.
        expect(buildMonthGrid('2026-08', 'mon').weeks).toHaveLength(6)
    })

    it('respects a Sunday week start', () => {
        const grid = buildMonthGrid('2026-12', 'sun')
        expect(grid.weeks[0]?.start).toBe('2026-11-29')
        expect(grid.weeks[0]?.cells.map((c) => c.weekday)).toEqual(
            weekdayOrder('sun')
        )
    })

    it('shifts months', () => {
        expect(shiftMonth('2026-12', 1)).toBe('2027-01')
        expect(shiftMonth('2026-01', -1)).toBe('2025-12')
        expect(shiftMonth('2026-06', 0)).toBe('2026-06')
        expect(shiftMonth('2026-06', -18)).toBe('2024-12')
    })
})
