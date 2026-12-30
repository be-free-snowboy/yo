import { Platform, type TextStyle } from 'react-native'

/**
 * iOS text styles (Large / default content size category). Sizes and line heights
 * mirror Apple's Human Interface Guidelines so the app reads like a native one.
 */
export type TextVariant =
    | 'largeTitle'
    | 'title1'
    | 'title2'
    | 'title3'
    | 'headline'
    | 'body'
    | 'callout'
    | 'subheadline'
    | 'footnote'
    | 'caption'

export interface TextStyleToken {
    readonly fontSize: number
    readonly lineHeight: number
    readonly fontWeight: NonNullable<TextStyle['fontWeight']>
    readonly letterSpacing: number
    /**
     * Upper bound for Dynamic Type scaling. Body copy may grow a lot; titles less so,
     * because they are already large and would wrap awkwardly.
     */
    readonly maxFontSizeMultiplier: number
}

export interface TypographyTokens {
    /** Rounded system face (SF Pro Rounded on iOS), the Fitness look. */
    readonly roundedFamily: string | undefined
    /** Default system face for body copy. */
    readonly textFamily: string | undefined
    readonly variants: Readonly<Record<TextVariant, TextStyleToken>>
    /**
     * Display numerals: workout counters and timers read from 2–3 m away. Their size is
     * derived from the screen, so they never scale with Dynamic Type (cap = 1).
     */
    readonly numeral: {
        readonly fontWeight: NonNullable<TextStyle['fontWeight']>
        readonly letterSpacing: number
        readonly maxFontSizeMultiplier: number
        /** Line height as a multiple of the font size. */
        readonly lineHeightRatio: number
    }
    /** Every number Yo shows uses tabular figures so digits never jitter. */
    readonly numericVariant: NonNullable<TextStyle['fontVariant']>
}

const token = (
    fontSize: number,
    lineHeight: number,
    fontWeight: NonNullable<TextStyle['fontWeight']>,
    letterSpacing: number,
    maxFontSizeMultiplier: number
): TextStyleToken =>
    Object.freeze({
        fontSize,
        lineHeight,
        fontWeight,
        letterSpacing,
        maxFontSizeMultiplier,
    })

/**
 * `ui-rounded` selects SF Pro Rounded on iOS. Android has no rounded system face, so
 * the default family is used there.
 */
export function resolveRoundedFamily(os: string): string | undefined {
    return os === 'ios' ? 'ui-rounded' : undefined
}

export const typography: TypographyTokens = Object.freeze({
    roundedFamily: resolveRoundedFamily(Platform.OS),
    textFamily: undefined,
    variants: Object.freeze({
        largeTitle: token(34, 41, '700', 0.4, 1.5),
        title1: token(28, 34, '700', 0.36, 1.6),
        title2: token(22, 28, '700', 0.35, 1.7),
        title3: token(20, 25, '600', 0.38, 1.8),
        headline: token(17, 22, '600', -0.41, 2),
        body: token(17, 22, '400', -0.41, 2),
        callout: token(16, 21, '400', -0.32, 2),
        subheadline: token(15, 20, '400', -0.24, 2),
        footnote: token(13, 18, '400', -0.08, 2),
        caption: token(12, 16, '400', 0, 2),
    }),
    numeral: Object.freeze({
        fontWeight: '700',
        letterSpacing: -2,
        maxFontSizeMultiplier: 1,
        lineHeightRatio: 1.05,
    }),
    numericVariant: Object.freeze(['tabular-nums']) as unknown as NonNullable<
        TextStyle['fontVariant']
    >,
})
