import { describe, expect, it } from 'vitest'
import { RepConsistency } from '../counting/rep-consistency'

describe('RepConsistency (trial #4, M8)', () => {
    it('the first rep must last the template minimum and overshoot the far threshold', () => {
        const c = new RepConsistency(800, 0.1)
        expect(c.evaluate(0.3, 500)).toBe('tooFast')
        expect(c.evaluate(0.12, 1000)).toBe('shallow')
        expect(c.evaluate(0.3, 1000)).toBeNull()
    })

    it('a signal without a rest baseline skips the first-rep depth check', () => {
        expect(new RepConsistency(800, 0).evaluate(0.01, 900)).toBeNull()
    })

    it('after three reps, a shallow or hurried rep next to them is noise', () => {
        const c = new RepConsistency(400, 0.1)
        for (const [range, ms] of [
            [0.3, 1000],
            [0.32, 1100],
            [0.28, 900],
        ] as const) {
            expect(c.evaluate(range, ms)).toBeNull()
            c.accept(range, ms)
        }
        expect(c.evaluate(0.15, 1000)).toBe('shallow')
        expect(c.evaluate(0.3, 400)).toBe('tooFast')
        expect(c.evaluate(0.2, 700)).toBeNull()
        c.reset()
        expect(c.evaluate(0.15, 1000)).toBeNull()
    })

    it('an opening pair confirms only when the two reps have the same shape (trial #5, M8)', () => {
        const c = new RepConsistency(400, 0.1)
        const real = { range: 0.3, durationMs: 1000, farMs: 400 }
        expect(
            c.confirms(real, { range: 0.2, durationMs: 700, farMs: 150 })
        ).toBe(true)
        // Half the range, under half the duration, or barely any hold: noise.
        expect(c.confirms(real, { ...real, range: 0.14 })).toBe(false)
        expect(c.confirms(real, { ...real, durationMs: 350 })).toBe(false)
        expect(c.confirms(real, { ...real, farMs: 40 })).toBe(false)
        expect(
            c.confirms(
                { range: 0, durationMs: 0, farMs: 0 },
                { range: 0, durationMs: 0, farMs: 0 }
            )
        ).toBe(true)
    })
})
