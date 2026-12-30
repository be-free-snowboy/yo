import { Switch, type StyleProp, type ViewStyle } from 'react-native'
import { defined } from '../../internal/props'
import { useTheme } from '../../theme/ThemeProvider'

export interface ToggleProps {
    readonly value: boolean
    readonly onValueChange: (value: boolean) => void
    readonly accessibilityLabel: string
    readonly disabled?: boolean
    /** On-state colour. Defaults to iOS system green. */
    readonly tint?: string
    readonly style?: StyleProp<ViewStyle>
    readonly testID?: string
}

const OFF_TRACK = 'rgba(120, 120, 128, 0.32)'

/**
 * The native switch, themed. The platform control already plays its own haptic on
 * iOS, so no extra haptic is added here.
 */
export function Toggle({
    value,
    onValueChange,
    accessibilityLabel,
    disabled = false,
    tint,
    style,
    testID,
}: ToggleProps) {
    const theme = useTheme()
    const on = tint ?? theme.colors.system.green
    return (
        <Switch
            value={value}
            onValueChange={onValueChange}
            disabled={disabled}
            accessibilityLabel={accessibilityLabel}
            trackColor={{ false: OFF_TRACK, true: on }}
            ios_backgroundColor={OFF_TRACK}
            thumbColor="#FFFFFF"
            {...defined({ style, testID })}
        />
    )
}
