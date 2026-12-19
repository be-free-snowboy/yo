/**
 * Pure scaling for the weekly trend chart: data space → view space. Kept free of React
 * so every edge case (empty series, flat series, trend lines outside the data range) is
 * unit-tested exactly.
 */
import type { Point } from './ring'

export class LinearScale {
    constructor(
        readonly domain: readonly [number, number],
        readonly range: readonly [number, number]
    ) {}

    map(value: number): number {
        const [d0, d1] = this.domain
        const [r0, r1] = this.range
        if (d1 === d0) return (r0 + r1) / 2
        return r0 + ((value - d0) / (d1 - d0)) * (r1 - r0)
    }
}

/** Trend as `value = intercept + slope × weekIndex` (index 0 is the first value). */
export interface SlopeTrend {
    readonly slope: number
    readonly intercept: number
}

/** Trend through two points in (weekIndex, value) space. */
export interface TwoPointTrend {
    readonly from: { readonly index: number; readonly value: number }
    readonly to: { readonly index: number; readonly value: number }
}

export type Trend = SlopeTrend | TwoPointTrend

export function toSlopeTrend(trend: Trend): SlopeTrend {
    if ('slope' in trend) return trend
    const { from, to } = trend
    if (to.index === from.index) {
        return { slope: 0, intercept: (from.value + to.value) / 2 }
    }
    const slope = (to.value - from.value) / (to.index - from.index)
    return { slope, intercept: from.value - slope * from.index }
}

export interface ChartPadding {
    readonly top: number
    readonly right: number
    readonly bottom: number
    readonly left: number
}

export interface ChartInput {
    readonly values: readonly number[]
    readonly width: number
    readonly height: number
    readonly trend?: Trend | undefined
    /** Week indices where the goal changed (drawn as vertical markers). */
    readonly goalChanges?: readonly number[] | undefined
    readonly padding?: ChartPadding | undefined
    /** Force the value axis to include 0 (volumes, counts). Default true. */
    readonly includeZero?: boolean | undefined
}

export interface ChartModel {
    readonly points: readonly Point[]
    /** SVG path for the series; empty when there are no values. */
    readonly linePath: string
    readonly trendLine: {
        readonly x1: number
        readonly y1: number
        readonly x2: number
        readonly y2: number
    } | null
    readonly markers: readonly { readonly index: number; readonly x: number }[]
    readonly xScale: LinearScale
    readonly yScale: LinearScale
}

export const DEFAULT_CHART_PADDING: ChartPadding = Object.freeze({
    top: 8,
    right: 8,
    bottom: 8,
    left: 8,
})

/** Value-axis domain covering the series and the trend, padded by 10 %. */
export function valueDomain(
    values: readonly number[],
    trend: SlopeTrend | null,
    includeZero: boolean
): [number, number] {
    const finite = values.filter((v) => Number.isFinite(v))
    const candidates = [...finite]
    if (trend !== null && finite.length > 0) {
        candidates.push(trend.intercept)
        candidates.push(trend.intercept + trend.slope * (values.length - 1))
    }
    if (includeZero) candidates.push(0)
    if (candidates.length === 0) return [0, 1]
    let lo = Math.min(...candidates)
    let hi = Math.max(...candidates)
    if (lo === hi) {
        const pad = Math.abs(lo) > 0 ? Math.abs(lo) * 0.1 : 1
        return [lo - pad, hi + pad]
    }
    const pad = (hi - lo) * 0.1
    if (!(includeZero && lo === 0)) lo -= pad
    hi += pad
    return [lo, hi]
}

const round = (n: number) => Math.round(n * 100) / 100

/** Builds every coordinate the chart draws. */
export function buildChartModel(input: ChartInput): ChartModel {
    const padding = input.padding ?? DEFAULT_CHART_PADDING
    const { values, width, height } = input
    const trend = input.trend === undefined ? null : toSlopeTrend(input.trend)
    const lastIndex = Math.max(0, values.length - 1)

    const xScale = new LinearScale(
        [0, lastIndex],
        [padding.left, width - padding.right]
    )
    const yScale = new LinearScale(
        valueDomain(values, trend, input.includeZero ?? true),
        [height - padding.bottom, padding.top]
    )

    const points: Point[] = []
    values.forEach((value, index) => {
        if (Number.isFinite(value)) {
            points.push({
                x: round(xScale.map(index)),
                y: round(yScale.map(value)),
            })
        }
    })
    const linePath = points
        .map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x} ${p.y}`)
        .join(' ')

    const trendLine =
        trend === null || values.length < 2
            ? null
            : {
                  x1: round(xScale.map(0)),
                  y1: round(yScale.map(trend.intercept)),
                  x2: round(xScale.map(lastIndex)),
                  y2: round(
                      yScale.map(trend.intercept + trend.slope * lastIndex)
                  ),
              }

    const markers = (input.goalChanges ?? [])
        .filter((i) => Number.isInteger(i) && i >= 0 && i <= lastIndex)
        .map((index) => ({ index, x: round(xScale.map(index)) }))

    return { points, linePath, trendLine, markers, xScale, yScale }
}
