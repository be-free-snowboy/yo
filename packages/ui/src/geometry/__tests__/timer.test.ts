import {
    displaySeconds,
    elapsedFraction,
    formatClock,
    isFinalCountdown,
    msUntilNextSecond,
    remainingFraction,
    remainingMs,
} from '../timer'

describe('remainingMs', () => {
    it('is the difference between deadline and now', () => {
        expect(remainingMs(10_000, 4_000)).toBe(6_000)
    })

    it('never goes negative after the deadline', () => {
        expect(remainingMs(10_000, 12_000)).toBe(0)
    })

    it('treats non-finite input as time up', () => {
        expect(remainingMs(Number.NaN, 1)).toBe(0)
        expect(remainingMs(1, Number.POSITIVE_INFINITY)).toBe(0)
    })

    it('stays exact after a long suspension (computed, not accumulated)', () => {
        const endsAt = 1_000_000 + 30_000
        expect(remainingMs(endsAt, 1_000_000 + 29_250)).toBe(750)
    })
})

describe('fractions', () => {
    it('remaining shrinks 1 → 0', () => {
        expect(remainingFraction(30_000, 30_000)).toBe(1)
        expect(remainingFraction(15_000, 30_000)).toBe(0.5)
        expect(remainingFraction(0, 30_000)).toBe(0)
        expect(remainingFraction(40_000, 30_000)).toBe(1)
    })

    it('elapsed is the complement', () => {
        expect(elapsedFraction(7_500, 30_000)).toBe(0.75)
    })

    it('handles a zero duration', () => {
        expect(remainingFraction(5, 0)).toBe(0)
        expect(elapsedFraction(5, 0)).toBe(1)
    })
})

describe('displaySeconds', () => {
    it('rounds up so 0 shows only at time up', () => {
        expect(displaySeconds(3000)).toBe(3)
        expect(displaySeconds(2001)).toBe(3)
        expect(displaySeconds(2000)).toBe(2)
        expect(displaySeconds(1)).toBe(1)
        expect(displaySeconds(0)).toBe(0)
        expect(displaySeconds(-50)).toBe(0)
    })
})

describe('isFinalCountdown', () => {
    it('covers the last three seconds only', () => {
        expect(isFinalCountdown(3001)).toBe(false)
        expect(isFinalCountdown(3000)).toBe(true)
        expect(isFinalCountdown(1)).toBe(true)
        expect(isFinalCountdown(0)).toBe(false)
        expect(isFinalCountdown(4500, 5000)).toBe(true)
    })
})

describe('msUntilNextSecond', () => {
    it('aligns ticks to second boundaries', () => {
        expect(msUntilNextSecond(2500)).toBe(500)
        expect(msUntilNextSecond(3000)).toBe(1000)
        expect(msUntilNextSecond(1)).toBe(1)
        expect(msUntilNextSecond(0)).toBeNull()
    })
})

describe('formatClock', () => {
    it.each([
        [0, '0'],
        [45, '45'],
        [59.9, '59'],
        [60, '1:00'],
        [90, '1:30'],
        [3599, '59:59'],
        [3725, '1:02:05'],
        [-4, '0'],
    ])('%p s → %p', (seconds, text) => {
        expect(formatClock(seconds)).toBe(text)
    })
})
