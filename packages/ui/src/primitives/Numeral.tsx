import { Text, type StyleProp, type TextStyle } from 'react-native'
import { defined } from '../internal/props'
import { useTheme } from '../theme/ThemeProvider'

export interface NumeralProps {
    readonly children: string | number
    /** Font size in points. Display numerals are sized from the screen, not Dynamic Type. */
    readonly size: number
    readonly color?: string
    readonly style?: StyleProp<TextStyle>
    readonly testID?: string
    /**
     * Numerals are usually described by their container (e.g. "반복 12회"); hide the raw
     * digits from VoiceOver unless the numeral stands alone.
     */
    readonly accessible?: boolean
}

/**
 * Huge rounded tabular numeral for workout screens (counters, timers) — legible from
 * 2–3 m. Shrinks to fit its line rather than wrapping or clipping.
 */
export function Numeral({
    children,
    size,
    color,
    style,
    testID,
    accessible = false,
}: NumeralProps) {
    const { colors, typography } = useTheme()
    const { numeral } = typography
    const base: TextStyle = {
        fontSize: size,
        lineHeight: Math.round(size * numeral.lineHeightRatio),
        fontWeight: numeral.fontWeight,
        letterSpacing: size >= 96 ? numeral.letterSpacing : 0,
        color: color ?? colors.label.primary,
        fontVariant: typography.numericVariant,
        textAlign: 'center',
        includeFontPadding: false,
        ...defined({ fontFamily: typography.roundedFamily }),
    }
    return (
        <Text
            {...defined({ testID })}
            accessible={accessible}
            importantForAccessibility={accessible ? 'auto' : 'no'}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.3}
            maxFontSizeMultiplier={numeral.maxFontSizeMultiplier}
            style={[base, style]}
        >
            {children}
        </Text>
    )
}
