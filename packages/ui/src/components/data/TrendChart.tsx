import { useMemo, useState } from 'react'
import {
    View,
    type LayoutChangeEvent,
    type StyleProp,
    type ViewStyle,
} from 'react-native'
import Svg, { Circle, Line, Path } from 'react-native-svg'
import { buildChartModel, type Trend } from '../../geometry/chart'
import { defined } from '../../internal/props'
import { useTheme } from '../../theme/ThemeProvider'

export interface TrendChartProps {
    /** One value per week, oldest first. Non-finite values are skipped. */
    readonly values: readonly number[]
    /** Theil–Sen (or any) trend in week-index space. */
    readonly trend?: Trend
    /** Week indices where the goal changed. */
    readonly goalChanges?: readonly number[]
    /** Required: a spoken summary (`6주 볼륨, 상승 추세`). */
    readonly accessibilityLabel: string
    /** Fixed width; omitted → fills the parent (measured). */
    readonly width?: number
    readonly height?: number
    readonly color?: string
    readonly includeZero?: boolean
    readonly style?: StyleProp<ViewStyle>
    readonly testID?: string
}

/** Compact weekly line chart with a dashed trend line and goal-change markers. */
export function TrendChart({
    values,
    trend,
    goalChanges,
    accessibilityLabel,
    width,
    height = 120,
    color,
    includeZero = true,
    style,
    testID,
}: TrendChartProps) {
    const theme = useTheme()
    const [measured, setMeasured] = useState(0)
    const w = width ?? measured
    const tint = color ?? theme.colors.ring.volume.solid
    const model = useMemo(
        () =>
            w > 0
                ? buildChartModel({
                      values,
                      width: w,
                      height,
                      trend,
                      goalChanges,
                      includeZero,
                  })
                : null,
        [values, w, height, trend, goalChanges, includeZero]
    )
    const onLayout = (event: LayoutChangeEvent) =>
        setMeasured(event.nativeEvent.layout.width)

    return (
        <View
            accessible
            accessibilityRole="image"
            accessibilityLabel={accessibilityLabel}
            {...(width === undefined ? { onLayout } : {})}
            {...defined({ testID })}
            style={[{ height, width: width ?? '100%' }, style]}
        >
            {model === null ? null : (
                <Svg width={w} height={height}>
                    {model.markers.map((marker) => (
                        <Line
                            key={`goal-${marker.index}`}
                            x1={marker.x}
                            x2={marker.x}
                            y1={0}
                            y2={height}
                            stroke={theme.colors.label.quaternary}
                            strokeWidth={1}
                            strokeDasharray="2 3"
                        />
                    ))}
                    {model.trendLine === null ? null : (
                        <Line
                            {...model.trendLine}
                            stroke={theme.colors.label.secondary}
                            strokeWidth={2}
                            strokeDasharray="6 5"
                            strokeLinecap="round"
                        />
                    )}
                    {model.linePath === '' ? null : (
                        <Path
                            d={model.linePath}
                            stroke={tint}
                            strokeWidth={3}
                            strokeLinejoin="round"
                            strokeLinecap="round"
                            fill="none"
                        />
                    )}
                    {model.points.map((p, i) => (
                        <Circle
                            key={`pt-${i}`}
                            cx={p.x}
                            cy={p.y}
                            r={i === model.points.length - 1 ? 5 : 3}
                            fill={tint}
                        />
                    ))}
                </Svg>
            )}
        </View>
    )
}
