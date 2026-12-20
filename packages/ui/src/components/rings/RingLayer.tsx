import { useEffect, useId } from 'react'
import {
    createAnimatedComponent,
    useAnimatedProps,
    useSharedValue,
} from 'react-native-reanimated'
import { Circle, Defs, G, LinearGradient, Stop } from 'react-native-svg'
import {
    dashOffset,
    endCapPoint,
    endCapShadowPoint,
    ringLaps,
    type RingGeometry,
} from '../../geometry/ring'
import type { RingPalette } from '../../theme/colors'
import { useMotion } from '../../theme/useMotion'

const AnimatedCircle = createAnimatedComponent(Circle)

/** Shadow under the overlapping lap's end cap. */
const CAP_SHADOW = 'rgba(0, 0, 0, 0.45)'

export interface RingLayerProps {
    readonly geometry: RingGeometry
    readonly palette: RingPalette
    readonly progress: number
    readonly animated: boolean
}

/**
 * One ring drawn inside a parent `<Svg>`: track, first-lap arc with gradient, and —
 * past 100 % — the overlapping lap with a shadowed end cap. Arcs start at 12 o'clock.
 */
export function RingLayer(props: RingLayerProps) {
    const gradientId = `yo-ring-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`
    const { geometry, palette } = props
    const { center, radius, strokeWidth } = geometry
    return (
        <G rotation={-90} origin={`${center}, ${center}`}>
            <Defs>
                <LinearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                    <Stop offset="0" stopColor={palette.start} />
                    <Stop offset="1" stopColor={palette.end} />
                </LinearGradient>
            </Defs>
            <Circle
                cx={center}
                cy={center}
                r={radius}
                stroke={palette.track}
                strokeWidth={strokeWidth}
                fill="none"
            />
            {props.animated ? (
                <AnimatedArcs {...props} gradientId={gradientId} />
            ) : (
                <StaticArcs {...props} gradientId={gradientId} />
            )}
        </G>
    )
}

interface ArcsProps extends RingLayerProps {
    readonly gradientId: string
}

function arcProps(geometry: RingGeometry) {
    return {
        cx: geometry.center,
        cy: geometry.center,
        r: geometry.radius,
        strokeWidth: geometry.strokeWidth,
        strokeDasharray: `${geometry.circumference} ${geometry.circumference}`,
        strokeLinecap: 'round' as const,
        fill: 'none',
    }
}

function StaticArcs({ geometry, palette, progress, gradientId }: ArcsProps) {
    const laps = ringLaps(progress)
    if (laps.laps === 0) return null
    const capRadius = geometry.strokeWidth / 2
    const cap = geometry.endCap(laps.overflow)
    const shadow = geometry.endCapShadow(laps.overflow)
    return (
        <>
            <Circle
                {...arcProps(geometry)}
                stroke={`url(#${gradientId})`}
                strokeDashoffset={geometry.dashOffset(laps.base)}
            />
            {laps.overflow > 0 ? (
                <>
                    <Circle
                        cx={shadow.x}
                        cy={shadow.y}
                        r={capRadius}
                        fill={CAP_SHADOW}
                    />
                    <Circle
                        {...arcProps(geometry)}
                        stroke={palette.end}
                        strokeDashoffset={geometry.dashOffset(laps.overflow)}
                    />
                    <Circle
                        cx={cap.x}
                        cy={cap.y}
                        r={capRadius}
                        fill={palette.end}
                    />
                </>
            ) : null}
        </>
    )
}

function AnimatedArcs({ geometry, palette, progress, gradientId }: ArcsProps) {
    const motion = useMotion()
    const value = useSharedValue(0)
    const { center, radius, strokeWidth, circumference } = geometry

    useEffect(() => {
        value.value = motion.timing(progress, 'ring')
    }, [progress, motion, value])

    const baseProps = useAnimatedProps(() => {
        const laps = ringLaps(value.value)
        return {
            strokeDashoffset: dashOffset(circumference, laps.base),
            strokeOpacity: laps.laps > 0 ? 1 : 0,
        }
    })
    const overflowProps = useAnimatedProps(() => {
        const laps = ringLaps(value.value)
        return {
            strokeDashoffset: dashOffset(circumference, laps.overflow),
            strokeOpacity: laps.overflow > 0 && laps.laps > 1 ? 1 : 0,
        }
    })
    const capProps = useAnimatedProps(() => {
        const laps = ringLaps(value.value)
        const p = endCapPoint(center, radius, laps.overflow)
        return { cx: p.x, cy: p.y, opacity: laps.laps > 1 ? 1 : 0 }
    })
    const shadowProps = useAnimatedProps(() => {
        const laps = ringLaps(value.value)
        const p = endCapShadowPoint(center, radius, laps.overflow, strokeWidth)
        return { cx: p.x, cy: p.y, opacity: laps.laps > 1 ? 1 : 0 }
    })

    return (
        <>
            <AnimatedCircle
                {...arcProps(geometry)}
                stroke={`url(#${gradientId})`}
                animatedProps={baseProps}
            />
            <AnimatedCircle
                r={strokeWidth / 2}
                fill={CAP_SHADOW}
                animatedProps={shadowProps}
            />
            <AnimatedCircle
                {...arcProps(geometry)}
                stroke={palette.end}
                animatedProps={overflowProps}
            />
            <AnimatedCircle
                r={strokeWidth / 2}
                fill={palette.end}
                animatedProps={capProps}
            />
        </>
    )
}
