import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native'
import { defined } from '../../internal/props'
import { YoText } from '../../primitives/YoText'
import { useTheme } from '../../theme/ThemeProvider'

export interface SetProgressProps {
    /** 1-based set in progress. */
    readonly current: number
    readonly total: number
    /** Text such as `세트 2/3`. */
    readonly format?: (current: number, total: number) => string
    /** Colour of completed and current dots. Defaults to the work phase colour. */
    readonly color?: string
    readonly showDots?: boolean
    readonly style?: StyleProp<ViewStyle>
    readonly testID?: string
}

export const defaultSetFormat = (current: number, total: number) =>
    `세트 ${current}/${total}`

/** `세트 2/3` with one dot per set: done (filled), current (ring), upcoming (dim). */
export function SetProgress({
    current,
    total,
    format = defaultSetFormat,
    color,
    showDots = true,
    style,
    testID,
}: SetProgressProps) {
    const theme = useTheme()
    const tint = color ?? theme.colors.phase.work
    const safeTotal = Math.max(0, Math.floor(total))
    const safeCurrent = Math.min(safeTotal, Math.max(0, Math.floor(current)))
    const text = format(safeCurrent, safeTotal)
    return (
        <View
            accessible
            accessibilityRole="progressbar"
            accessibilityLabel={text}
            accessibilityValue={{ min: 0, max: safeTotal, now: safeCurrent }}
            {...defined({ testID })}
            style={[styles.row, { gap: theme.spacing.md }, style]}
        >
            <YoText variant="title3" rounded numeric weight="700">
                {text}
            </YoText>
            {showDots ? (
                <View style={[styles.row, { gap: 6 }]}>
                    {Array.from({ length: safeTotal }, (_, i) => {
                        const index = i + 1
                        const done = index < safeCurrent
                        const active = index === safeCurrent
                        return (
                            <View
                                key={index}
                                testID={
                                    testID === undefined
                                        ? undefined
                                        : `${testID}-dot-${index}`
                                }
                                style={[
                                    styles.dot,
                                    {
                                        backgroundColor: done
                                            ? tint
                                            : active
                                              ? 'transparent'
                                              : theme.colors.label.quaternary,
                                        borderColor: active
                                            ? tint
                                            : 'transparent',
                                    },
                                ]}
                            />
                        )
                    })}
                </View>
            ) : null}
        </View>
    )
}

const styles = StyleSheet.create({
    row: { flexDirection: 'row', alignItems: 'center' },
    dot: { width: 12, height: 12, borderRadius: 6, borderWidth: 2.5 },
})
