import type { LiveCoaching } from '@yo/application'
import {
    SKELETON_BONES,
    projectSkeleton,
    type PoseFrame,
    type ViewSize,
} from '@yo/motion'
import { useTheme } from '@yo/ui'
import { useEffect, useState } from 'react'
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native'
import Svg, { Circle, Line } from 'react-native-svg'
import { poseFrames } from '../../adapters/pose'

/** A pose older than this is gone: a frozen skeleton would look like tracking. */
const STALE_MS = 700

/**
 * The user's own skeleton on the mirrored preview: thin and quiet, with only the joints of
 * the current correction in colour. It draws what the coach saw, so when the camera loses
 * someone the lines disappear instead of guessing.
 */
export function SkeletonOverlay({
    live,
}: {
    readonly live: () => LiveCoaching | undefined
}) {
    const theme = useTheme()
    const [size, setSize] = useState<ViewSize>({ width: 0, height: 0 })
    const [frame, setFrame] = useState<PoseFrame | undefined>(undefined)
    useEffect(() => {
        let gone: ReturnType<typeof setTimeout> | undefined
        const stop = poseFrames.watchFrames((next) => {
            clearTimeout(gone)
            gone = setTimeout(() => setFrame(undefined), STALE_MS)
            setFrame(next)
        })
        return () => {
            clearTimeout(gone)
            stop()
        }
    }, [])
    const onLayout = ({ nativeEvent }: LayoutChangeEvent) =>
        setSize({
            width: nativeEvent.layout.width,
            height: nativeEvent.layout.height,
        })
    const joints = frame ? projectSkeleton(frame, size) : []
    const fault = new Set(live()?.fault?.joints ?? [])
    return (
        <View
            style={StyleSheet.absoluteFill}
            onLayout={onLayout}
            pointerEvents="none"
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            testID="workout.skeleton"
        >
            {joints.length > 0 ? (
                <Svg width={size.width} height={size.height}>
                    {SKELETON_BONES.map(([a, b]) => {
                        const from = joints[a]
                        const to = joints[b]
                        if (!from || !to) return null
                        const wrong = fault.has(a) && fault.has(b)
                        return (
                            <Line
                                key={`${a}-${b}`}
                                x1={from.x}
                                y1={from.y}
                                x2={to.x}
                                y2={to.y}
                                stroke={
                                    wrong
                                        ? theme.colors.tone.warning
                                        : theme.colors.label.primary
                                }
                                strokeOpacity={wrong ? 1 : 0.6}
                                strokeWidth={wrong ? 8 : 3}
                                strokeLinecap="round"
                            />
                        )
                    })}
                    {[...fault].map((j) => {
                        const at = joints[j]
                        return at ? (
                            <Circle
                                key={j}
                                cx={at.x}
                                cy={at.y}
                                r={12}
                                fill={theme.colors.tone.warning}
                            />
                        ) : null
                    })}
                </Svg>
            ) : null}
        </View>
    )
}
