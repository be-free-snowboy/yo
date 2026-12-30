import {
    StyleSheet,
    View,
    type AccessibilityActionEvent,
    type StyleProp,
    type ViewStyle,
} from 'react-native'
import { useHaptics } from '../../haptics/HapticsProvider'
import { defined } from '../../internal/props'
import { YoText } from '../../primitives/YoText'
import { useTheme } from '../../theme/ThemeProvider'
import { IconButton } from './IconButton'

export interface StepperLabels {
    readonly decrement: string
    readonly increment: string
}

export const DEFAULT_STEPPER_LABELS: StepperLabels = Object.freeze({
    decrement: '감소',
    increment: '증가',
})

export interface StepperProps {
    readonly value: number
    readonly onChange: (value: number) => void
    /** What is being adjusted (e.g. `통증`). Required for VoiceOver. */
    readonly accessibilityLabel: string
    readonly min?: number
    readonly max?: number
    readonly step?: number
    /** Display text for the value (units, `분`, `초`). */
    readonly format?: (value: number) => string
    readonly size?: 'regular' | 'large'
    readonly disabled?: boolean
    /** Colour of the value text. */
    readonly valueColor?: string
    readonly labels?: StepperLabels
    readonly style?: StyleProp<ViewStyle>
    readonly testID?: string
}

/** Clamps `value + delta` into [min, max]; returns `value` when nothing would change. */
export function stepValue(
    value: number,
    delta: number,
    min: number,
    max: number
): number {
    const next = Math.min(max, Math.max(min, value + delta))
    // Avoid binary drift on fractional steps (0.1 + 0.2).
    return Math.round(next * 1e6) / 1e6
}

/**
 * − value + stepper. VoiceOver treats it as one adjustable element (swipe up/down),
 * the native pattern; the buttons stay large for touch.
 */
export function Stepper({
    value,
    onChange,
    accessibilityLabel,
    min = 0,
    max = Number.POSITIVE_INFINITY,
    step = 1,
    format = String,
    size = 'regular',
    disabled = false,
    valueColor,
    labels = DEFAULT_STEPPER_LABELS,
    style,
    testID,
}: StepperProps) {
    const theme = useTheme()
    const haptics = useHaptics()
    const canDecrement = !disabled && value > min
    const canIncrement = !disabled && value < max

    const change = (delta: number) => {
        const next = stepValue(value, delta, min, max)
        if (next === value) return
        void haptics.selection()
        onChange(next)
    }
    const onAccessibilityAction = (event: AccessibilityActionEvent) => {
        if (event.nativeEvent.actionName === 'increment') change(step)
        if (event.nativeEvent.actionName === 'decrement') change(-step)
    }
    const text = format(value)
    const large = size === 'large'

    return (
        <View
            accessible
            accessibilityRole="adjustable"
            accessibilityLabel={accessibilityLabel}
            accessibilityValue={{
                ...(Number.isFinite(min) ? { min } : {}),
                ...(Number.isFinite(max) ? { max } : {}),
                now: value,
                text,
            }}
            accessibilityState={{ disabled }}
            accessibilityActions={[
                { name: 'increment', label: labels.increment },
                { name: 'decrement', label: labels.decrement },
            ]}
            onAccessibilityAction={onAccessibilityAction}
            {...defined({ testID })}
            style={[
                styles.row,
                { gap: large ? theme.spacing.lg : theme.spacing.md },
                style,
            ]}
        >
            <IconButton
                icon="minus"
                accessibilityLabel={labels.decrement}
                onPress={() => change(-step)}
                disabled={!canDecrement}
                haptic="none"
                size={large ? 'large' : 'regular'}
            />
            <YoText
                variant={large ? 'largeTitle' : 'title2'}
                rounded
                numeric
                align="center"
                {...defined({ color: valueColor })}
                style={{ minWidth: large ? 72 : 48 }}
            >
                {text}
            </YoText>
            <IconButton
                icon="plus"
                accessibilityLabel={labels.increment}
                onPress={() => change(step)}
                disabled={!canIncrement}
                haptic="none"
                size={large ? 'large' : 'regular'}
            />
        </View>
    )
}

const styles = StyleSheet.create({
    row: { flexDirection: 'row', alignItems: 'center' },
})
