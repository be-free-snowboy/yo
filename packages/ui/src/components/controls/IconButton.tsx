import type { StyleProp, ViewStyle } from 'react-native'
import { Icon, type IconName } from '../../icons/Icon'
import { defined } from '../../internal/props'
import type { HapticFeedback } from '../../primitives/haptic'
import { ScalePressable } from '../../primitives/ScalePressable'
import { hitSlopFor } from '../../theme/layout'
import { useTheme } from '../../theme/ThemeProvider'
import { buttonColors, type ButtonVariant } from './buttonColors'

export type IconButtonSize = 'small' | 'regular' | 'large' | number

export interface IconButtonProps {
    readonly icon: IconName
    /** Required: an icon has no text for VoiceOver to read. */
    readonly accessibilityLabel: string
    /** What pressing it does, when the label alone does not say (e.g. a toggle's state). */
    readonly accessibilityHint?: string
    readonly onPress: () => void
    readonly onLongPress?: () => void
    readonly variant?: ButtonVariant
    readonly size?: IconButtonSize
    readonly tint?: string
    readonly disabled?: boolean
    readonly haptic?: HapticFeedback
    readonly style?: StyleProp<ViewStyle>
    readonly testID?: string
}

/** Circular icon button. `large` (64 pt) is for workout screens. */
export function IconButton({
    icon,
    accessibilityLabel,
    accessibilityHint,
    onPress,
    onLongPress,
    variant = 'gray',
    size = 'regular',
    tint,
    disabled = false,
    haptic = 'light',
    style,
    testID,
}: IconButtonProps) {
    const theme = useTheme()
    const diameter =
        typeof size === 'number'
            ? size
            : size === 'small'
              ? 30
              : size === 'regular'
                ? theme.touch.minTarget
                : theme.touch.largeTarget
    const colors = buttonColors(
        variant,
        tint ??
            (variant === 'gray'
                ? theme.colors.label.primary
                : theme.colors.accent),
        theme.colors
    )
    return (
        <ScalePressable
            accessibilityRole="button"
            accessibilityLabel={accessibilityLabel}
            accessibilityState={{ disabled }}
            {...defined({ testID, onLongPress, accessibilityHint })}
            disabled={disabled}
            haptic={haptic}
            onPress={onPress}
            hitSlop={hitSlopFor(diameter, theme.touch.minTarget)}
            style={[
                {
                    width: diameter,
                    height: diameter,
                    borderRadius: diameter / 2,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: colors.background,
                    opacity: disabled ? 0.38 : 1,
                },
                style,
            ]}
        >
            <Icon
                name={icon}
                size={Math.round(diameter * 0.45)}
                color={colors.foreground}
                weight={diameter >= 56 ? 2.8 : 2.4}
            />
        </ScalePressable>
    )
}
