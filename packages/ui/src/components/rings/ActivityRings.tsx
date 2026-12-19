import { useMemo } from 'react'
import { View, type StyleProp, type ViewStyle } from 'react-native'
import Svg from 'react-native-svg'
import { formatPercent } from '../../geometry/format'
import { RingGeometry } from '../../geometry/ring'
import { defined } from '../../internal/props'
import type { RingKind } from '../../theme/colors'
import { useTheme } from '../../theme/ThemeProvider'
import { RingLayer } from './RingLayer'

/** Weekly or daily ring values (YO_ARCHITECTURE.md §7), each 0…n. */
export interface RingValues {
    readonly volume: number
    readonly achievement: number
    readonly consistency: number
}

export type RingLabels = Readonly<Record<RingKind, string>>

export const DEFAULT_RING_LABELS: RingLabels = Object.freeze({
    volume: '볼륨',
    achievement: '달성',
    consistency: '꾸준함',
})

/** Outer → inner, as Move / Exercise / Stand in Apple Fitness. */
export const RING_ORDER: readonly RingKind[] = Object.freeze([
    'volume',
    'achievement',
    'consistency',
])

export interface ActivityRingsProps {
    readonly values: RingValues
    readonly size?: number
    /** Defaults to 10 % of `size`. */
    readonly strokeWidth?: number
    /** Gap between rings. Defaults to 1.5 % of `size`. */
    readonly gap?: number
    readonly animated?: boolean
    /** Expose the rings to VoiceOver (default). Off inside cells that label themselves. */
    readonly accessible?: boolean
    readonly labels?: RingLabels
    readonly style?: StyleProp<ViewStyle>
    readonly testID?: string
}

/** Spoken summary, e.g. "볼륨 80%, 달성 100%, 꾸준함 60%". */
export function describeRings(values: RingValues, labels: RingLabels): string {
    return RING_ORDER.map(
        (kind) => `${labels[kind]} ${formatPercent(values[kind])}`
    ).join(', ')
}

/** The three concentric rings: volume (outer), achievement, consistency (inner). */
export function ActivityRings({
    values,
    size = 180,
    strokeWidth,
    gap,
    animated = true,
    accessible = true,
    labels = DEFAULT_RING_LABELS,
    style,
    testID,
}: ActivityRingsProps) {
    const { colors } = useTheme()
    const stroke = strokeWidth ?? Math.max(2, size * 0.1)
    const spacing = gap ?? size * 0.015
    const outer = useMemo(() => new RingGeometry(size, stroke), [size, stroke])
    return (
        <View
            accessible={accessible}
            {...(accessible
                ? {
                      accessibilityRole: 'image' as const,
                      accessibilityLabel: describeRings(values, labels),
                  }
                : {
                      importantForAccessibility: 'no-hide-descendants' as const,
                  })}
            {...defined({ testID })}
            style={[{ width: size, height: size }, style]}
        >
            <Svg width={size} height={size}>
                {RING_ORDER.map((kind, index) => (
                    <RingLayer
                        key={kind}
                        geometry={outer.nested(index, spacing)}
                        palette={colors.ring[kind]}
                        progress={values[kind]}
                        animated={animated}
                    />
                ))}
            </Svg>
        </View>
    )
}
