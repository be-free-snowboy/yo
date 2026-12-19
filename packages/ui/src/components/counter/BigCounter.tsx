import { useEffect, useRef } from 'react'
import {
    StyleSheet,
    useWindowDimensions,
    View,
    type StyleProp,
    type ViewStyle,
} from 'react-native'
import Animated, {
    useAnimatedStyle,
    useSharedValue,
    withSequence,
    withSpring,
    withTiming,
} from 'react-native-reanimated'
import { defined } from '../../internal/props'
import { Numeral } from '../../primitives/Numeral'
import { YoText } from '../../primitives/YoText'
import { useTheme } from '../../theme/ThemeProvider'
import { useMotion } from '../../theme/useMotion'

export interface BigCounterProps {
    readonly value: number
    /** Target reps; shown small as `/ 12` under the count. */
    readonly target?: number
    /** What is counted, for VoiceOver (`반복`). */
    readonly label?: string
    /** Numeral size. Defaults to ~38 % of the screen height (half the screen with its line). */
    readonly size?: number
    readonly color?: string
    readonly style?: StyleProp<ViewStyle>
    readonly testID?: string
}

/**
 * The rep count on the camera screen, sized to be read from 2–3 m away. Each change
 * gives a subtle spring "bump" (none with Reduce Motion). Announced politely, so
 * VoiceOver users hear counts without the screen being touched.
 */
export function BigCounter({
    value,
    target,
    label = '반복',
    size,
    color,
    style,
    testID,
}: BigCounterProps) {
    const theme = useTheme()
    const motion = useMotion()
    const window = useWindowDimensions()
    const fontSize = size ?? Math.round(window.height * 0.38)
    const scale = useSharedValue(1)
    const previous = useRef(value)
    const reduced = motion.reduced

    useEffect(() => {
        if (previous.current === value) return
        previous.current = value
        if (reduced) return
        scale.value = withSequence(
            withTiming(1.06, { duration: 90 }),
            withSpring(1, { ...theme.motion.springs.snappy })
        )
    }, [value, reduced, scale, theme])

    const bump = useAnimatedStyle(() => ({
        transform: [{ scale: scale.value }],
    }))
    const spoken =
        target === undefined
            ? `${label} ${value}`
            : `${label} ${value} / ${target}`

    return (
        <View
            accessible
            accessibilityRole="text"
            accessibilityLabel={spoken}
            accessibilityLiveRegion="polite"
            accessibilityValue={{
                now: value,
                ...(target === undefined ? {} : { min: 0, max: target }),
            }}
            {...defined({ testID })}
            style={[styles.root, style]}
        >
            <Animated.View style={bump}>
                <Numeral size={fontSize} {...defined({ color })}>
                    {value}
                </Numeral>
            </Animated.View>
            {target === undefined ? null : (
                <YoText
                    variant="title1"
                    tone="secondary"
                    rounded
                    numeric
                    align="center"
                    style={{ marginTop: -theme.spacing.sm }}
                >
                    {`/ ${target}`}
                </YoText>
            )}
        </View>
    )
}

const styles = StyleSheet.create({
    root: { alignItems: 'center', justifyContent: 'center' },
})
