import { useMemo } from 'react'
import { View, type StyleProp, type ViewStyle } from 'react-native'
import Svg from 'react-native-svg'
import { toPercent } from '../../geometry/format'
import { RingGeometry } from '../../geometry/ring'
import { defined } from '../../internal/props'
import type { RingKind, RingPalette } from '../../theme/colors'
import { useTheme } from '../../theme/ThemeProvider'
import { RingLayer } from './RingLayer'

export interface ActivityRingProps {
    /** 0…n. Values above 1 draw an overlapping lap, like Apple's rings. */
    readonly progress: number
    /** Ring family. Defaults to `achievement`. Ignored when `palette` is set. */
    readonly kind?: RingKind
    readonly palette?: RingPalette
    readonly size?: number
    /** Defaults to 12 % of `size`. */
    readonly strokeWidth?: number
    /** Fill in with an animation (off for dense grids). Default true. */
    readonly animated?: boolean
    /** What the ring measures, read by VoiceOver with the percentage. */
    readonly accessibilityLabel?: string
    readonly style?: StyleProp<ViewStyle>
    readonly testID?: string
}

/** A single Fitness-style activity ring. */
export function ActivityRing({
    progress,
    kind = 'achievement',
    palette,
    size = 120,
    strokeWidth,
    animated = true,
    accessibilityLabel,
    style,
    testID,
}: ActivityRingProps) {
    const { colors } = useTheme()
    const stroke = strokeWidth ?? Math.max(2, size * 0.12)
    const geometry = useMemo(
        () => new RingGeometry(size, stroke),
        [size, stroke]
    )
    const percent = toPercent(progress)
    return (
        <View
            accessible
            accessibilityRole="progressbar"
            accessibilityValue={{
                min: 0,
                max: 100,
                now: percent,
                text: `${percent}%`,
            }}
            {...defined({ accessibilityLabel, testID })}
            style={[{ width: size, height: size }, style]}
        >
            <Svg width={size} height={size}>
                <RingLayer
                    geometry={geometry}
                    palette={palette ?? colors.ring[kind]}
                    progress={progress}
                    animated={animated}
                />
            </Svg>
        </View>
    )
}
