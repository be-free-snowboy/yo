import {
    arcEndAngle,
    clamp01,
    dashOffset,
    endCapPoint,
    endCapShadowPoint,
    maxNestedRings,
    pointOnCircle,
    RingGeometry,
    ringLaps,
    sanitizeProgress,
} from '../ring'

describe('sanitizeProgress', () => {
    it.each([
        [Number.NaN, 0],
        [-0.5, 0],
        [0, 0],
        [0.4, 0.4],
        [2.5, 2.5],
        [Number.POSITIVE_INFINITY, 1],
    ])('%p → %p', (input, expected) => {
        expect(sanitizeProgress(input)).toBe(expected)
    })
})

describe('clamp01', () => {
    it('clamps and treats NaN as 0', () => {
        expect(clamp01(-1)).toBe(0)
        expect(clamp01(0.3)).toBe(0.3)
        expect(clamp01(7)).toBe(1)
        expect(clamp01(Number.NaN)).toBe(0)
    })
})

describe('ringLaps', () => {
    it('has no laps without progress', () => {
        expect(ringLaps(0)).toEqual({ base: 0, overflow: 0, laps: 0 })
        expect(ringLaps(-3)).toEqual({ base: 0, overflow: 0, laps: 0 })
    })

    it('fills the first lap up to 100 %', () => {
        expect(ringLaps(0.25)).toEqual({ base: 0.25, overflow: 0, laps: 1 })
        expect(ringLaps(1)).toEqual({ base: 1, overflow: 0, laps: 1 })
    })

    it('draws progress beyond 100 % as an overlapping lap', () => {
        const laps = ringLaps(1.3)
        expect(laps.base).toBe(1)
        expect(laps.overflow).toBeCloseTo(0.3)
        expect(laps.laps).toBe(2)
    })

    it('shows a full overlapping lap at exact multiples', () => {
        expect(ringLaps(2)).toEqual({ base: 1, overflow: 1, laps: 2 })
        expect(ringLaps(3)).toEqual({ base: 1, overflow: 1, laps: 3 })
    })

    it('keeps wrapping on the third lap', () => {
        const laps = ringLaps(2.75)
        expect(laps.overflow).toBeCloseTo(0.75)
        expect(laps.laps).toBe(3)
    })
})

describe('dashOffset', () => {
    it('hides the whole dash at 0 and none at 1', () => {
        expect(dashOffset(100, 0)).toBe(100)
        expect(dashOffset(100, 1)).toBe(0)
        expect(dashOffset(100, 0.25)).toBe(75)
    })

    it('clamps fractions outside 0…1', () => {
        expect(dashOffset(100, 1.5)).toBe(0)
        expect(dashOffset(100, -1)).toBe(100)
    })
})

describe('end cap', () => {
    it('starts at angle 0 and completes a full turn', () => {
        expect(arcEndAngle(0)).toBe(0)
        expect(arcEndAngle(0.5)).toBeCloseTo(Math.PI)
        expect(arcEndAngle(1)).toBeCloseTo(2 * Math.PI)
    })

    it('places points on the circle (rotated frame)', () => {
        const p = pointOnCircle(50, 40, 0)
        expect(p).toEqual({ x: 90, y: 50 })
        const q = endCapPoint(50, 40, 0.25)
        expect(q.x).toBeCloseTo(50)
        expect(q.y).toBeCloseTo(90)
    })

    it('puts the shadow slightly ahead of the cap', () => {
        const cap = endCapPoint(50, 40, 0)
        const shadow = endCapShadowPoint(50, 40, 0, 10)
        expect(shadow.y).toBeGreaterThan(cap.y)
        expect(Math.hypot(shadow.x - 50, shadow.y - 50)).toBeCloseTo(40)
    })

    it('has no lead on a degenerate radius', () => {
        expect(endCapShadowPoint(0, 0, 0.5, 10)).toEqual(endCapPoint(0, 0, 0.5))
    })
})

describe('RingGeometry', () => {
    it('derives centre, radius and circumference', () => {
        const g = new RingGeometry(100, 10)
        expect(g.center).toBe(50)
        expect(g.radius).toBe(45)
        expect(g.circumference).toBeCloseTo(2 * Math.PI * 45)
        expect(g.dashOffset(0.5)).toBeCloseTo(g.circumference / 2)
        expect(g.endCap(0)).toEqual({ x: 95, y: 50 })
        expect(g.endCapShadow(0).y).toBeGreaterThan(50)
    })

    it('nests concentric rings inside the same canvas', () => {
        const outer = new RingGeometry(100, 10)
        const middle = outer.nested(1, 2)
        const inner = outer.nested(2, 2)
        expect(middle.center).toBe(50)
        expect(middle.radius).toBe(45 - 12)
        expect(inner.radius).toBe(45 - 24)
        expect(outer.nested(0, 2).radius).toBe(45)
    })

    it.each([
        [0, 10, 0],
        [100, 0, 0],
        [100, 10, 45],
        [Number.NaN, 10, 0],
    ])('rejects size %p stroke %p inset %p', (size, stroke, inset) => {
        expect(() => new RingGeometry(size, stroke, inset)).toThrow(RangeError)
    })
})

describe('maxNestedRings', () => {
    it('counts rings that fit', () => {
        expect(maxNestedRings(100, 10, 2)).toBe(4)
        expect(maxNestedRings(20, 10, 2)).toBe(1)
        expect(maxNestedRings(0, 10, 2)).toBe(0)
        expect(maxNestedRings(100, 0, 2)).toBe(0)
    })
})
