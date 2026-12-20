import {
    buildChartModel,
    DEFAULT_CHART_PADDING,
    LinearScale,
    toSlopeTrend,
    valueDomain,
} from '../chart'

describe('LinearScale', () => {
    it('maps linearly, including inverted ranges', () => {
        const s = new LinearScale([0, 10], [100, 0])
        expect(s.map(0)).toBe(100)
        expect(s.map(10)).toBe(0)
        expect(s.map(2.5)).toBe(75)
    })

    it('maps a degenerate domain to the middle', () => {
        expect(new LinearScale([3, 3], [0, 50]).map(3)).toBe(25)
    })
})

describe('toSlopeTrend', () => {
    it('passes slope trends through', () => {
        const t = { slope: 2, intercept: 1 }
        expect(toSlopeTrend(t)).toBe(t)
    })

    it('converts two points', () => {
        expect(
            toSlopeTrend({
                from: { index: 1, value: 10 },
                to: { index: 5, value: 18 },
            })
        ).toEqual({ slope: 2, intercept: 8 })
    })

    it('treats coincident points as flat', () => {
        expect(
            toSlopeTrend({
                from: { index: 2, value: 4 },
                to: { index: 2, value: 6 },
            })
        ).toEqual({ slope: 0, intercept: 5 })
    })
})

describe('valueDomain', () => {
    it('includes zero and pads the top', () => {
        expect(valueDomain([10, 20], null, true)).toEqual([0, 22])
    })

    it('pads both ends without zero', () => {
        const [lo, hi] = valueDomain([10, 20], null, false)
        expect(lo).toBeCloseTo(9)
        expect(hi).toBeCloseTo(21)
    })

    it('widens to include the trend line', () => {
        const [, hi] = valueDomain([10, 12], { slope: 10, intercept: 0 }, true)
        expect(hi).toBeGreaterThanOrEqual(10)
        const [lo2] = valueDomain([10, 12], { slope: -20, intercept: 5 }, false)
        expect(lo2).toBeLessThan(-14)
    })

    it('expands flat series', () => {
        expect(valueDomain([5, 5], null, false)).toEqual([4.5, 5.5])
        expect(valueDomain([0, 0], null, false)).toEqual([-1, 1])
    })

    it('falls back for empty input', () => {
        expect(valueDomain([], null, false)).toEqual([0, 1])
        expect(valueDomain([Number.NaN], null, false)).toEqual([0, 1])
    })
})

describe('buildChartModel', () => {
    const padding = { top: 0, right: 0, bottom: 0, left: 0 }

    it('lays points out left to right, higher values higher', () => {
        const m = buildChartModel({
            values: [0, 10],
            width: 100,
            height: 50,
            padding,
            includeZero: true,
        })
        expect(m.points).toEqual([
            { x: 0, y: 50 },
            { x: 100, y: expect.any(Number) },
        ])
        expect(m.points[1]?.y).toBeLessThan(50)
        expect(m.linePath).toMatch(/^M0 50 L100 /)
    })

    it('draws the trend across the whole series', () => {
        const m = buildChartModel({
            values: [10, 12, 14],
            width: 200,
            height: 100,
            padding,
            trend: { slope: 2, intercept: 10 },
        })
        expect(m.trendLine).not.toBeNull()
        expect(m.trendLine?.x1).toBe(0)
        expect(m.trendLine?.x2).toBe(200)
        expect(m.trendLine?.y1).toBe(m.points[0]?.y)
        expect(m.trendLine?.y2).toBe(m.points[2]?.y)
    })

    it('omits the trend for a single value and centres the point', () => {
        const m = buildChartModel({
            values: [5],
            width: 100,
            height: 40,
            padding,
            trend: { slope: 1, intercept: 5 },
        })
        expect(m.trendLine).toBeNull()
        expect(m.points[0]?.x).toBe(50)
    })

    it('skips non-finite values', () => {
        const m = buildChartModel({
            values: [1, Number.NaN, 3],
            width: 100,
            height: 40,
            padding,
        })
        expect(m.points).toHaveLength(2)
        expect(m.points[1]?.x).toBe(100)
    })

    it('places goal-change markers and drops out-of-range ones', () => {
        const m = buildChartModel({
            values: [1, 2, 3, 4, 5],
            width: 400,
            height: 40,
            padding,
            goalChanges: [2, -1, 9, 1.5],
        })
        expect(m.markers).toEqual([{ index: 2, x: 200 }])
    })

    it('returns an empty path for no data and uses default padding', () => {
        const m = buildChartModel({ values: [], width: 100, height: 40 })
        expect(m.linePath).toBe('')
        expect(m.points).toEqual([])
        expect(m.xScale.range).toEqual([
            DEFAULT_CHART_PADDING.left,
            100 - DEFAULT_CHART_PADDING.right,
        ])
    })
})
