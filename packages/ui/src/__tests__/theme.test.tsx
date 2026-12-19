import { renderHook } from '@testing-library/react-native'
import type { ReactNode } from 'react'
import {
    createTheme,
    darkTheme,
    hitSlopFor,
    readableOn,
    resolveRoundedFamily,
    ThemeProvider,
    useMotion,
    useTheme,
    withAlpha,
} from '../theme'

describe('colour helpers', () => {
    it('converts hex to rgba and clamps alpha', () => {
        expect(withAlpha('#FA114F', 0.5)).toBe('rgba(250, 17, 79, 0.5)')
        expect(withAlpha('#000000', 2)).toBe('rgba(0, 0, 0, 1)')
        expect(withAlpha('#ffffff', -1)).toBe('rgba(255, 255, 255, 0)')
        expect(() => withAlpha('red', 0.5)).toThrow(RangeError)
    })

    it('picks a readable foreground', () => {
        expect(readableOn('#A0FF0A')).toBe('#000000')
        expect(readableOn('#FFFFFF')).toBe('#000000')
        expect(readableOn('#000000')).toBe('#FFFFFF')
        expect(readableOn('#0A84FF')).toBe('#FFFFFF')
        expect(readableOn('rgba(0,0,0,1)')).toBe('#FFFFFF')
    })
})

describe('tokens', () => {
    it('maps ring families to Yo semantics and phases to colours', () => {
        const { colors } = darkTheme
        expect(colors.background).toBe('#000000')
        expect(colors.surface).toBe('#1C1C1E')
        expect(colors.ring.volume.solid).toBe('#FA114F')
        expect(colors.ring.achievement.solid).toBe('#92E82A')
        expect(colors.ring.consistency.solid).toBe('#1EEAEF')
        expect(colors.phase.work).toBe(colors.ring.achievement.solid)
        expect(colors.phase.rest).toBe(colors.system.blue)
        expect(colors.phase.prepare).toBe(colors.system.orange)
    })

    it('mirrors the iOS type scale', () => {
        const v = darkTheme.typography.variants
        expect([v.largeTitle.fontSize, v.largeTitle.lineHeight]).toEqual([
            34, 41,
        ])
        expect(v.title1.fontSize).toBe(28)
        expect(v.headline.fontWeight).toBe('600')
        expect(v.caption.fontSize).toBe(12)
        expect(darkTheme.typography.numeral.maxFontSizeMultiplier).toBe(1)
        expect(darkTheme.typography.numericVariant).toEqual(['tabular-nums'])
    })

    it('uses the rounded face on iOS only', () => {
        expect(resolveRoundedFamily('ios')).toBe('ui-rounded')
        expect(resolveRoundedFamily('android')).toBeUndefined()
    })

    it('grows small controls to the 44-pt minimum', () => {
        expect(hitSlopFor(34)).toEqual({ top: 5, bottom: 5, left: 5, right: 5 })
        expect(hitSlopFor(64)).toEqual({ top: 0, bottom: 0, left: 0, right: 0 })
    })

    it('creates themes with group overrides', () => {
        const t = createTheme({
            colors: { accent: '#FF0000' },
            touch: { longPressMs: 800 },
        })
        expect(t.colors.accent).toBe('#FF0000')
        expect(t.colors.surface).toBe(darkTheme.colors.surface)
        expect(t.touch.longPressMs).toBe(800)
        expect(t.touch.minTarget).toBe(44)
        expect(Object.isFrozen(t)).toBe(true)
        expect(createTheme().colors).toEqual(darkTheme.colors)
    })
})

describe('ThemeProvider and useMotion', () => {
    it('falls back to the dark theme without a provider', async () => {
        const { result } = await renderHook(() => useTheme())
        expect(result.current).toBe(darkTheme)
    })

    it('provides an overridden theme', async () => {
        const custom = createTheme({ colors: { accent: '#123456' } })
        const wrapper = ({ children }: { readonly children: ReactNode }) => (
            <ThemeProvider theme={custom}>{children}</ThemeProvider>
        )
        const { result } = await renderHook(() => useTheme(), { wrapper })
        expect(result.current.colors.accent).toBe('#123456')
    })

    it('returns targets directly when motion is reduced', async () => {
        const wrapper = ({ children }: { readonly children: ReactNode }) => (
            <ThemeProvider reduceMotion>{children}</ThemeProvider>
        )
        const { result } = await renderHook(() => useMotion(), { wrapper })
        expect(result.current.reduced).toBe(true)
        expect(result.current.spring(1)).toBe(1)
        expect(result.current.timing(0.5, 'slow')).toBe(0.5)
        expect(typeof result.current.linear(0, 1000)).not.toBe('undefined')
    })

    it('builds animations when motion is allowed', async () => {
        const wrapper = ({ children }: { readonly children: ReactNode }) => (
            <ThemeProvider reduceMotion={false}>{children}</ThemeProvider>
        )
        const { result } = await renderHook(() => useMotion(), { wrapper })
        expect(result.current.reduced).toBe(false)
        expect(result.current.spring(1, 'bouncy')).not.toBe(1)
        expect(result.current.timing(1, 120)).not.toBe(1)
        expect(result.current.timing(1)).not.toBe(1)
    })
})
