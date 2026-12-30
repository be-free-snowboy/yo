import {
    ActivityIndicator,
    StyleSheet,
    View,
    type StyleProp,
    type ViewStyle,
} from 'react-native'
import { Icon, type IconName } from '../../icons/Icon'
import { defined } from '../../internal/props'
import type { HapticFeedback } from '../../primitives/haptic'
import { ScalePressable } from '../../primitives/ScalePressable'
import { YoText } from '../../primitives/YoText'
import { hitSlopFor } from '../../theme/layout'
import { useTheme } from '../../theme/ThemeProvider'
import { buttonColors, type ButtonVariant } from './buttonColors'

export type ButtonSize = 'small' | 'medium' | 'large'

const HEIGHT: Readonly<Record<ButtonSize, number>> = {
    small: 34,
    medium: 44,
    large: 56,
}

export interface ButtonProps {
    readonly title: string
    readonly onPress: () => void
    readonly variant?: ButtonVariant
    readonly size?: ButtonSize
    /** Tint colour. Defaults to the accent. */
    readonly tint?: string
    readonly icon?: IconName
    readonly loading?: boolean
    readonly disabled?: boolean
    /** Stretch to the container width (sheet and onboarding CTAs). */
    readonly fullWidth?: boolean
    /** Feedback on press. Defaults to a light impact. */
    readonly haptic?: HapticFeedback
    readonly accessibilityHint?: string
    readonly style?: StyleProp<ViewStyle>
    readonly testID?: string
}

/**
 * iOS-style button. Large buttons are rounded rectangles (Fitness CTAs); small and
 * medium ones are capsules. Every size keeps a ≥ 44-pt hit area.
 */
export function Button({
    title,
    onPress,
    variant = 'filled',
    size = 'medium',
    tint,
    icon,
    loading = false,
    disabled = false,
    fullWidth = false,
    haptic = 'light',
    accessibilityHint,
    style,
    testID,
}: ButtonProps) {
    const theme = useTheme()
    const colors = buttonColors(
        variant,
        tint ?? theme.colors.accent,
        theme.colors
    )
    const height = HEIGHT[size]
    const inactive = disabled || loading
    const labelVariant = size === 'small' ? 'subheadline' : 'headline'
    return (
        <ScalePressable
            accessibilityRole="button"
            accessibilityLabel={title}
            accessibilityState={{ disabled: inactive, busy: loading }}
            {...defined({ accessibilityHint, testID })}
            disabled={inactive}
            haptic={haptic}
            onPress={onPress}
            hitSlop={hitSlopFor(height, theme.touch.minTarget)}
            style={[
                styles.base,
                {
                    minHeight: height,
                    paddingHorizontal: size === 'small' ? 14 : 20,
                    backgroundColor: colors.background,
                    borderRadius:
                        size === 'large' ? theme.radii.card : theme.radii.pill,
                    opacity: disabled ? 0.38 : 1,
                },
                fullWidth ? styles.fullWidth : null,
                style,
            ]}
        >
            <View style={[styles.content, loading ? styles.hidden : null]}>
                {icon === undefined ? null : (
                    <Icon
                        name={icon}
                        size={size === 'small' ? 15 : 18}
                        color={colors.foreground}
                    />
                )}
                <YoText
                    variant={labelVariant}
                    weight="600"
                    color={colors.foreground}
                    numberOfLines={1}
                >
                    {title}
                </YoText>
            </View>
            {loading ? (
                <ActivityIndicator
                    style={StyleSheet.absoluteFill}
                    color={colors.foreground}
                />
            ) : null}
        </ScalePressable>
    )
}

const styles = StyleSheet.create({
    base: {
        alignItems: 'center',
        justifyContent: 'center',
        borderCurve: 'continuous',
        alignSelf: 'flex-start',
    },
    fullWidth: { alignSelf: 'stretch' },
    content: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
    },
    hidden: { opacity: 0 },
})
