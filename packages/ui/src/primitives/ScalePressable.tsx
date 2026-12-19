import type { ReactNode } from 'react'
import {
    Pressable,
    type GestureResponderEvent,
    type PressableProps,
    type StyleProp,
    type ViewStyle,
} from 'react-native'
import {
    createAnimatedComponent,
    interpolate,
    useAnimatedStyle,
    useSharedValue,
} from 'react-native-reanimated'
import { useHaptics } from '../haptics/HapticsProvider'
import { useTheme } from '../theme/ThemeProvider'
import { useMotion } from '../theme/useMotion'
import { triggerHaptic, type HapticFeedback } from './haptic'

const AnimatedPressable = createAnimatedComponent(Pressable)

export interface ScalePressableProps extends Omit<
    PressableProps,
    'style' | 'children'
> {
    readonly children?: ReactNode
    readonly style?: StyleProp<ViewStyle>
    /** Feedback on commit (`onPress`). Defaults to none; buttons pass `light`. */
    readonly haptic?: HapticFeedback
    /** Scale while held. Defaults to the theme's `pressedScale`. */
    readonly pressedScale?: number
}

/**
 * Pressable with the iOS spring "squish": scales down while held and springs back.
 * With Reduce Motion it dims instead of scaling. Haptics fire on commit, through the
 * injected `HapticsPort`.
 */
export function ScalePressable({
    children,
    style,
    haptic = 'none',
    pressedScale,
    onPressIn,
    onPressOut,
    onPress,
    disabled,
    ...rest
}: ScalePressableProps) {
    const theme = useTheme()
    const motion = useMotion()
    const haptics = useHaptics()
    const pressed = useSharedValue(0)
    const scaleTo = pressedScale ?? theme.motion.pressedScale
    const dimTo = theme.motion.pressedOpacity
    const reduced = motion.reduced

    const animatedStyle = useAnimatedStyle(() => {
        if (reduced) {
            return { opacity: interpolate(pressed.value, [0, 1], [1, dimTo]) }
        }
        return {
            transform: [
                { scale: interpolate(pressed.value, [0, 1], [1, scaleTo]) },
            ],
        }
    })

    const handlePressIn = (event: GestureResponderEvent) => {
        pressed.value = reduced ? 1 : motion.spring(1, 'snappy')
        onPressIn?.(event)
    }
    const handlePressOut = (event: GestureResponderEvent) => {
        pressed.value = reduced ? 0 : motion.spring(0, 'bouncy')
        onPressOut?.(event)
    }
    const handlePress = (event: GestureResponderEvent) => {
        triggerHaptic(haptics, haptic)
        onPress?.(event)
    }

    return (
        <AnimatedPressable
            {...rest}
            disabled={disabled === true}
            onPressIn={handlePressIn}
            onPressOut={handlePressOut}
            onPress={handlePress}
            style={[style, animatedStyle]}
        >
            {children}
        </AnimatedPressable>
    )
}
