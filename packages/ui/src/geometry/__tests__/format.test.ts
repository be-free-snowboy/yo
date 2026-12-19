import {
    deltaDirection,
    formatPercent,
    formatSigned,
    toPercent,
} from '../format'

describe('format', () => {
    it('converts ratios to percentages without clamping overflow', () => {
        expect(toPercent(0.824)).toBe(82)
        expect(toPercent(1.35)).toBe(135)
        expect(toPercent(-1)).toBe(0)
        expect(toPercent(Number.NaN)).toBe(0)
        expect(formatPercent(0.6)).toBe('60%')
    })

    it('classifies deltas', () => {
        expect(deltaDirection(2)).toBe('up')
        expect(deltaDirection(-0.5)).toBe('down')
        expect(deltaDirection(0)).toBe('flat')
        expect(deltaDirection(Number.NaN)).toBe('flat')
    })

    it('formats signed values with a true minus', () => {
        expect(formatSigned(3)).toBe('+3')
        expect(formatSigned(-2)).toBe('\u22122')
        expect(formatSigned(0)).toBe('0')
        expect(formatSigned(0.04, 1)).toBe('0.0')
        expect(formatSigned(1.25, 1)).toBe('+1.3')
    })
})
