import type { ReactNode } from 'react'
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native'
import { IconButton } from '../controls/IconButton'
import { defined } from '../../internal/props'
import { useTheme } from '../../theme/ThemeProvider'

export interface RepAdjusterLabels {
    readonly decrement: string
    readonly increment: string
}

export const DEFAULT_REP_ADJUSTER_LABELS: RepAdjusterLabels = Object.freeze({
    decrement: '한 개 빼기',
    increment: '한 개 더하기',
})

export interface RepAdjusterProps {
    /** Called with −1 or +1; the runner records it as a correction. */
    readonly onAdjust: (delta: -1 | 1) => void
    /** Disable −1 (e.g. at zero reps). */
    readonly canDecrement?: boolean
    readonly canIncrement?: boolean
    /** Content between the buttons, typically a `BigCounter`. */
    readonly children?: ReactNode
    readonly labels?: RepAdjusterLabels
    readonly style?: StyleProp<ViewStyle>
    readonly testID?: string
}

/**
 * Large − / + buttons for correcting a camera count. 64-pt targets with a medium
 * impact, because they are hit mid-set with sweaty hands.
 */
export function RepAdjuster({
    onAdjust,
    canDecrement = true,
    canIncrement = true,
    children,
    labels = DEFAULT_REP_ADJUSTER_LABELS,
    style,
    testID,
}: RepAdjusterProps) {
    const theme = useTheme()
    return (
        <View
            {...defined({ testID })}
            style={[styles.row, { gap: theme.spacing.lg }, style]}
        >
            <IconButton
                icon="minus"
                size="large"
                haptic="medium"
                accessibilityLabel={labels.decrement}
                disabled={!canDecrement}
                onPress={() => onAdjust(-1)}
            />
            <View style={styles.middle}>{children}</View>
            <IconButton
                icon="plus"
                size="large"
                haptic="medium"
                accessibilityLabel={labels.increment}
                disabled={!canIncrement}
                onPress={() => onAdjust(1)}
            />
        </View>
    )
}

const styles = StyleSheet.create({
    row: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
    },
    middle: { flex: 1, alignItems: 'center' },
})
