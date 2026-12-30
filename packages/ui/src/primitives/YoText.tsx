import { Text, type TextProps, type TextStyle } from 'react-native'
import type { TextVariant } from '../theme/typography'
import { defined } from '../internal/props'
import { useTheme } from '../theme/ThemeProvider'

export type LabelTone = 'primary' | 'secondary' | 'tertiary' | 'quaternary'

export interface YoTextProps extends TextProps {
    /** iOS text style. Defaults to `body`. */
    readonly variant?: TextVariant
    /** Semantic label colour. Ignored when `color` is set. */
    readonly tone?: LabelTone
    /** Explicit colour (ring, phase or tint colours). */
    readonly color?: string
    /** Tabular figures, so changing numbers never shift horizontally. */
    readonly numeric?: boolean
    /** Use the rounded face (Fitness numerals and titles). */
    readonly rounded?: boolean
    readonly weight?: TextStyle['fontWeight']
    readonly align?: TextStyle['textAlign']
}

/**
 * Text bound to the iOS type scale. Dynamic Type is honoured up to the variant's
 * `maxFontSizeMultiplier`, so body copy grows for low-vision users without breaking
 * titles.
 */
export function YoText({
    variant = 'body',
    tone = 'primary',
    color,
    numeric = false,
    rounded = false,
    weight,
    align,
    style,
    maxFontSizeMultiplier,
    ...rest
}: YoTextProps) {
    const { colors, typography } = useTheme()
    const token = typography.variants[variant]
    const family = rounded ? typography.roundedFamily : typography.textFamily
    const base: TextStyle = {
        fontSize: token.fontSize,
        lineHeight: token.lineHeight,
        fontWeight: weight ?? token.fontWeight,
        letterSpacing: token.letterSpacing,
        color: color ?? colors.label[tone],
        ...defined({
            fontFamily: family,
            fontVariant: numeric ? typography.numericVariant : undefined,
            textAlign: align,
        }),
    }
    return (
        <Text
            {...rest}
            maxFontSizeMultiplier={
                maxFontSizeMultiplier ?? token.maxFontSizeMultiplier
            }
            style={[base, style]}
        />
    )
}
