import { useEffect, useState } from 'react'
import {
    Pressable,
    StyleSheet,
    View,
    type LayoutChangeEvent,
    type StyleProp,
    type ViewStyle,
} from 'react-native'
import Animated, {
    useAnimatedStyle,
    useSharedValue,
} from 'react-native-reanimated'
import { useHaptics } from '../../haptics/HapticsProvider'
import { defined } from '../../internal/props'
import { YoText } from '../../primitives/YoText'
import { useTheme } from '../../theme/ThemeProvider'
import { useMotion } from '../../theme/useMotion'

export interface Segment<T extends string | number> {
    readonly value: T
    readonly label: string
    /** Spoken label when the visible one is terse. */
    readonly accessibilityLabel?: string
}

export interface SegmentedControlProps<T extends string | number> {
    readonly segments: readonly Segment<T>[]
    /** Selected value; `null` when nothing is chosen yet (readiness check). */
    readonly value: T | null
    readonly onChange: (value: T) => void
    readonly accessibilityLabel?: string
    readonly disabled?: boolean
    /** Height of the control. Default 36 (≥ 44 pt hit area via padding). */
    readonly height?: number
    readonly style?: StyleProp<ViewStyle>
    readonly testID?: string
}

const TRACK = 'rgba(118, 118, 128, 0.24)'
const THUMB = '#636366'
const INSET = 2

/** iOS segmented control with a sliding thumb and selection haptics. */
export function SegmentedControl<T extends string | number>({
    segments,
    value,
    onChange,
    accessibilityLabel,
    disabled = false,
    height = 36,
    style,
    testID,
}: SegmentedControlProps<T>) {
    const theme = useTheme()
    const motion = useMotion()
    const haptics = useHaptics()
    const [width, setWidth] = useState(0)
    const index = segments.findIndex((s) => s.value === value)
    const segmentWidth =
        segments.length > 0
            ? Math.max(0, width - INSET * 2) / segments.length
            : 0
    const offset = useSharedValue(0)

    useEffect(() => {
        if (index < 0) return
        offset.value = motion.spring(index * segmentWidth, 'snappy')
    }, [index, segmentWidth, motion, offset])

    const thumbStyle = useAnimatedStyle(() => ({
        transform: [{ translateX: offset.value }],
    }))

    const onLayout = (event: LayoutChangeEvent) =>
        setWidth(event.nativeEvent.layout.width)

    return (
        <View
            accessibilityRole="tablist"
            {...defined({ accessibilityLabel, testID })}
            onLayout={onLayout}
            style={[
                styles.track,
                {
                    height,
                    borderRadius: theme.radii.md - 3,
                    opacity: disabled ? 0.38 : 1,
                    marginVertical: Math.max(
                        0,
                        (theme.touch.minTarget - height) / 2
                    ),
                },
                style,
            ]}
        >
            {index >= 0 && segmentWidth > 0 ? (
                <Animated.View
                    pointerEvents="none"
                    style={[
                        styles.thumb,
                        {
                            width: segmentWidth,
                            borderRadius: theme.radii.md - 5,
                        },
                        thumbStyle,
                    ]}
                />
            ) : null}
            {segments.map((segment) => {
                const selected = segment.value === value
                return (
                    <Pressable
                        key={String(segment.value)}
                        accessibilityRole="tab"
                        accessibilityLabel={
                            segment.accessibilityLabel ?? segment.label
                        }
                        accessibilityState={{ selected, disabled }}
                        disabled={disabled}
                        hitSlop={{
                            top: Math.max(
                                0,
                                (theme.touch.minTarget - height) / 2
                            ),
                            bottom: Math.max(
                                0,
                                (theme.touch.minTarget - height) / 2
                            ),
                        }}
                        onPress={() => {
                            if (selected) return
                            void haptics.selection()
                            onChange(segment.value)
                        }}
                        style={styles.segment}
                    >
                        <YoText
                            variant="subheadline"
                            weight={selected ? '600' : '500'}
                            numberOfLines={1}
                            align="center"
                        >
                            {segment.label}
                        </YoText>
                    </Pressable>
                )
            })}
        </View>
    )
}

const styles = StyleSheet.create({
    track: {
        flexDirection: 'row',
        backgroundColor: TRACK,
        padding: INSET,
        borderCurve: 'continuous',
    },
    thumb: {
        position: 'absolute',
        top: INSET,
        bottom: INSET,
        left: INSET,
        backgroundColor: THUMB,
        borderCurve: 'continuous',
        shadowColor: '#000000',
        shadowOpacity: 0.12,
        shadowRadius: 4,
        shadowOffset: { width: 0, height: 2 },
    },
    segment: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: 6,
    },
})
