import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native'
import { Icon, type IconName } from '../../icons/Icon'
import { defined } from '../../internal/props'
import { YoText } from '../../primitives/YoText'
import { readableOn, withAlpha, type Tone } from '../../theme/colors'
import { useTheme } from '../../theme/ThemeProvider'

export interface PillBadgeProps {
    readonly label: string
    readonly tone?: Tone
    /** Explicit #RRGGBB colour; overrides `tone`. */
    readonly color?: string
    readonly icon?: IconName
    readonly variant?: 'tinted' | 'filled'
    readonly accessibilityLabel?: string
    readonly style?: StyleProp<ViewStyle>
    readonly testID?: string
}

/** Small capsule label (`AI 제안`, `+1세트`, ★ extra workout). */
export function PillBadge({
    label,
    tone = 'neutral',
    color,
    icon,
    variant = 'tinted',
    accessibilityLabel,
    style,
    testID,
}: PillBadgeProps) {
    const theme = useTheme()
    const tint = color ?? theme.colors.tone[tone]
    const filled = variant === 'filled'
    const foreground = filled ? readableOn(tint) : tint
    return (
        <View
            accessible
            accessibilityRole="text"
            accessibilityLabel={accessibilityLabel ?? label}
            {...defined({ testID })}
            style={[
                styles.pill,
                { backgroundColor: filled ? tint : withAlpha(tint, 0.2) },
                style,
            ]}
        >
            {icon === undefined ? null : (
                <Icon name={icon} size={12} color={foreground} />
            )}
            <YoText variant="caption" weight="700" color={foreground} numeric>
                {label}
            </YoText>
        </View>
    )
}

const styles = StyleSheet.create({
    pill: {
        flexDirection: 'row',
        alignItems: 'center',
        alignSelf: 'flex-start',
        gap: 4,
        paddingHorizontal: 8,
        paddingVertical: 3,
        borderRadius: 999,
    },
})
