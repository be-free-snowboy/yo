import { useEffect } from 'react'
import { View, type StyleProp, type ViewStyle } from 'react-native'
import Animated, {
    useAnimatedStyle,
    useSharedValue,
} from 'react-native-reanimated'
import { clamp01 } from '../../geometry/ring'
import { toPercent } from '../../geometry/format'
import { defined } from '../../internal/props'
import { withAlpha } from '../../theme/colors'
import { useTheme } from '../../theme/ThemeProvider'
import { useMotion } from '../../theme/useMotion'

export interface ProgressBarProps {
    /** 0…1 (clamped). */
    readonly progress: number
    readonly color?: string
    readonly height?: number
    readonly accessibilityLabel?: string
    readonly style?: StyleProp<ViewStyle>
    readonly testID?: string
}

/** Capsule progress bar with an eased fill. */
export function ProgressBar({
    progress,
    color,
    height = 6,
    accessibilityLabel,
    style,
    testID,
}: ProgressBarProps) {
    const theme = useTheme()
    const motion = useMotion()
    const tint = color ?? theme.colors.accent
    const target = clamp01(progress)
    const fill = useSharedValue(motion.reduced ? target : 0)
    useEffect(() => {
        fill.value = motion.timing(target, 'slow')
    }, [target, fill, motion])
    const fillStyle = useAnimatedStyle(() => ({
        width: `${fill.value * 100}%`,
    }))
    return (
        <View
            accessible
            accessibilityRole="progressbar"
            accessibilityValue={{ min: 0, max: 100, now: toPercent(target) }}
            {...defined({ accessibilityLabel, testID })}
            style={[
                {
                    height,
                    borderRadius: height / 2,
                    overflow: 'hidden',
                    backgroundColor: /^#[0-9a-f]{6}$/i.test(tint)
                        ? withAlpha(tint, 0.22)
                        : theme.colors.elevated,
                },
                style,
            ]}
        >
            <Animated.View
                style={[
                    { height, borderRadius: height / 2, backgroundColor: tint },
                    fillStyle,
                ]}
            />
        </View>
    )
}
