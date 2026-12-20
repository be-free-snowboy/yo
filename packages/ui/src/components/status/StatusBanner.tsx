import { useEffect } from 'react'
import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native'
import Animated, {
    useAnimatedStyle,
    useSharedValue,
} from 'react-native-reanimated'
import { Icon, type IconName } from '../../icons/Icon'
import { defined } from '../../internal/props'
import { YoText } from '../../primitives/YoText'
import { withAlpha, type Tone } from '../../theme/colors'
import { useTheme } from '../../theme/ThemeProvider'
import { useMotion } from '../../theme/useMotion'

export interface StatusBannerProps {
    /** The message, e.g. `인식 중`, `몸이 화면 밖`, `속도 부족`. Supplied by the caller. */
    readonly message: string
    readonly tone?: Tone
    readonly icon?: IconName
    /** `large` for workout screens read from a distance. Default `large`. */
    readonly size?: 'regular' | 'large'
    readonly style?: StyleProp<ViewStyle>
    readonly testID?: string
}

const DEFAULT_ICON: Readonly<Record<Tone, IconName>> = {
    neutral: 'figure',
    info: 'figure',
    success: 'check',
    warning: 'exclamation',
    danger: 'exclamation',
}

/**
 * Capsule status line for the camera screen (recognition state, framing and tempo
 * prompts). Warnings are announced as alerts. Fades in when it appears; mount it only
 * while the status applies.
 */
export function StatusBanner({
    message,
    tone = 'info',
    icon,
    size = 'large',
    style,
    testID,
}: StatusBannerProps) {
    const theme = useTheme()
    const motion = useMotion()
    const color = theme.colors.tone[tone]
    const appear = useSharedValue(motion.reduced ? 1 : 0)
    useEffect(() => {
        appear.value = motion.timing(1, 'normal')
    }, [appear, motion])
    const appearStyle = useAnimatedStyle(() => ({
        opacity: appear.value,
        transform: [{ translateY: (1 - appear.value) * -8 }],
    }))
    const large = size === 'large'
    const urgent = tone === 'warning' || tone === 'danger'
    return (
        <Animated.View
            accessible
            accessibilityRole={urgent ? 'alert' : 'text'}
            accessibilityLabel={message}
            accessibilityLiveRegion={urgent ? 'assertive' : 'polite'}
            {...defined({ testID })}
            style={[
                styles.base,
                {
                    backgroundColor: withAlpha(color, 0.2),
                    borderColor: withAlpha(color, 0.45),
                    borderRadius: theme.radii.pill,
                    paddingVertical: large ? 12 : 8,
                    paddingHorizontal: large ? 20 : 14,
                    gap: large ? 10 : 6,
                },
                appearStyle,
                style,
            ]}
        >
            <Icon
                name={icon ?? DEFAULT_ICON[tone]}
                size={large ? 26 : 18}
                color={color}
            />
            <YoText
                variant={large ? 'title2' : 'headline'}
                rounded
                weight="700"
                color={color}
                numberOfLines={2}
                style={styles.message}
            >
                {message}
            </YoText>
        </Animated.View>
    )
}

const styles = StyleSheet.create({
    base: {
        flexDirection: 'row',
        alignItems: 'center',
        alignSelf: 'center',
        maxWidth: '100%',
        borderWidth: StyleSheet.hairlineWidth,
    },
    message: { flexShrink: 1, minWidth: 0 },
})
