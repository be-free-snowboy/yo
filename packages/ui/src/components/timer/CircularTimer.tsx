import { useEffect, useMemo } from 'react'
import {
    Pressable,
    StyleSheet,
    useWindowDimensions,
    View,
    type AccessibilityActionEvent,
    type StyleProp,
    type ViewStyle,
} from 'react-native'
import Animated, {
    createAnimatedComponent,
    useAnimatedProps,
    useAnimatedStyle,
    useSharedValue,
    withSequence,
    withSpring,
    withTiming,
} from 'react-native-reanimated'
import Svg, { Circle, G } from 'react-native-svg'
import { dashOffset, RingGeometry } from '../../geometry/ring'
import {
    displaySeconds,
    formatClock,
    isFinalCountdown,
    remainingFraction,
    remainingMs,
} from '../../geometry/timer'
import { useHaptics } from '../../haptics/HapticsProvider'
import { defined } from '../../internal/props'
import { Numeral } from '../../primitives/Numeral'
import { useCountdownNow, type Clock } from '../../primitives/useCountdownNow'
import { useLongPressGesture } from '../../primitives/useLongPressGesture'
import { YoText } from '../../primitives/YoText'
import { withAlpha } from '../../theme/colors'
import { useTheme } from '../../theme/ThemeProvider'
import { useMotion } from '../../theme/useMotion'

const AnimatedCircle = createAnimatedComponent(Circle)

/** Timed phases a countdown ring can show. */
export type TimerPhase = 'prepare' | 'work' | 'rest'

export interface TimerLabels {
    readonly prepare: string
    readonly work: string
    readonly rest: string
    readonly paused: string
    /** Spoken remaining time, e.g. `남은 시간 30초`. */
    readonly remaining: (seconds: number) => string
    /** VoiceOver action names. */
    readonly toggleAction: string
    readonly skipAction: string
}

export const DEFAULT_TIMER_LABELS: TimerLabels = Object.freeze({
    prepare: '준비',
    work: '운동',
    rest: '휴식',
    paused: '일시정지',
    remaining: (seconds: number) => `남은 시간 ${seconds}초`,
    toggleAction: '일시정지 또는 재개',
    skipAction: '건너뛰기',
})

export interface CircularTimerProps {
    readonly phase: TimerPhase
    /** Wall-clock instant (epoch ms) at which the phase ends. */
    readonly endsAt: number
    /** Full length of the phase, for the ring's proportion. */
    readonly durationMs: number
    /** Controlled "now" (epoch ms). Omit to let the timer follow `clock`. */
    readonly now?: number
    /** Clock used when `now` is omitted. Defaults to `Date.now`. */
    readonly clock?: Clock
    /** When set, the timer is frozen at this remaining time and shown as paused. */
    readonly paused?: { readonly remainingMs: number }
    /** Exercise name above the numerals. */
    readonly title?: string
    /** Extra line under the phase word (e.g. `세트 2/3`). */
    readonly caption?: string
    /** Long press anywhere: pause / resume (sweaty hands, no precise taps). */
    readonly onLongPress?: () => void
    /** Two long presses in a row: skip the phase. */
    readonly onDoubleLongPress?: () => void
    /** Haptic tick on each of the final three seconds. Default true. */
    readonly hapticCountdown?: boolean
    /** Ring diameter. Defaults to ~88 % of the screen's short side. */
    readonly size?: number
    readonly strokeWidth?: number
    readonly labels?: TimerLabels
    readonly style?: StyleProp<ViewStyle>
    readonly testID?: string
}

/**
 * Full-screen countdown ring for timer mode. The ring shrinks as time passes and is
 * coloured by phase (work green, rest blue, prepare orange); the remaining seconds sit
 * in the centre, huge. Remaining time is derived from `endsAt − now` on every render,
 * and the ring sweep runs on the UI thread, so the display stays correct across
 * locking, backgrounding and dropped frames. The final three seconds pulse.
 */
export function CircularTimer({
    phase,
    endsAt,
    durationMs,
    now: controlledNow,
    clock,
    paused,
    title,
    caption,
    onLongPress,
    onDoubleLongPress,
    hapticCountdown = true,
    size,
    strokeWidth,
    labels = DEFAULT_TIMER_LABELS,
    style,
    testID,
}: CircularTimerProps) {
    const theme = useTheme()
    const motion = useMotion()
    const haptics = useHaptics()
    const window = useWindowDimensions()

    const isPaused = paused !== undefined
    const internalNow = useCountdownNow(
        endsAt,
        controlledNow === undefined && !isPaused,
        clock
    )
    const now = controlledNow ?? internalNow
    const remaining = isPaused
        ? Math.max(0, paused.remainingMs)
        : remainingMs(endsAt, now)
    const seconds = displaySeconds(remaining)
    const final = !isPaused && isFinalCountdown(remaining)

    const diameter =
        size ?? Math.max(160, Math.min(window.width, window.height) * 0.88)
    const stroke = strokeWidth ?? Math.max(8, diameter * 0.075)
    const geometry = useMemo(
        () => new RingGeometry(diameter, stroke),
        [diameter, stroke]
    )
    const color = isPaused
        ? theme.colors.phase.paused
        : theme.colors.phase[phase]

    // Ring sweep: on every render (at least once per displayed second) snap to the true
    // fraction and run linearly towards 0 on the UI thread. Re-anchoring each second keeps
    // the ring exact even if frame time stalled while the device slept.
    const fraction = useSharedValue(remainingFraction(remaining, durationMs))
    useEffect(() => {
        fraction.value = remainingFraction(remaining, durationMs)
        if (!isPaused && remaining > 0) {
            fraction.value = motion.linear(0, remaining)
        }
    }, [remaining, durationMs, isPaused, fraction, motion])

    const { circumference } = geometry
    const arcProps = useAnimatedProps(() => ({
        strokeDashoffset: dashOffset(circumference, fraction.value),
    }))

    // Final countdown: pulse the numerals and tick once per second.
    const pulse = useSharedValue(1)
    const reduced = motion.reduced
    useEffect(() => {
        if (!final) return
        if (hapticCountdown) void haptics.impact('rigid')
        if (!reduced) {
            pulse.value = withSequence(
                withTiming(1.12, { duration: 110 }),
                withSpring(1, { ...theme.motion.springs.bouncy })
            )
        }
    }, [seconds, final, hapticCountdown, haptics, reduced, pulse, theme])
    const pulseStyle = useAnimatedStyle(() => ({
        transform: [{ scale: pulse.value }],
    }))

    const handleLongPress = useLongPressGesture({
        onLongPress,
        onDoubleLongPress,
        windowMs: theme.touch.doubleLongPressWindowMs,
        clock,
    })
    const onAccessibilityAction = (event: AccessibilityActionEvent) => {
        const name = event.nativeEvent.actionName
        if (name === 'magicTap' || name === 'longpress') onLongPress?.()
        if (name === 'escape' || name === 'skip') onDoubleLongPress?.()
    }

    const phaseWord = isPaused ? labels.paused : labels[phase]
    const clockText = formatClock(seconds)
    const { center, radius } = geometry

    return (
        <Pressable
            accessible
            accessibilityRole="timer"
            accessibilityLabel={[title, phaseWord, caption]
                .filter((part) => part !== undefined && part !== '')
                .join(', ')}
            accessibilityValue={{ text: labels.remaining(seconds) }}
            accessibilityActions={[
                { name: 'magicTap', label: labels.toggleAction },
                { name: 'longpress', label: labels.toggleAction },
                ...(onDoubleLongPress === undefined
                    ? []
                    : [{ name: 'skip', label: labels.skipAction }]),
            ]}
            onAccessibilityAction={onAccessibilityAction}
            onLongPress={handleLongPress}
            delayLongPress={theme.touch.longPressMs}
            {...defined({ testID })}
            style={[styles.root, style]}
        >
            <View style={{ width: diameter, height: diameter }}>
                <Svg width={diameter} height={diameter}>
                    <G rotation={-90} origin={`${center}, ${center}`}>
                        <Circle
                            cx={center}
                            cy={center}
                            r={radius}
                            stroke={withAlpha(color, 0.22)}
                            strokeWidth={stroke}
                            fill="none"
                        />
                        <AnimatedCircle
                            cx={center}
                            cy={center}
                            r={radius}
                            stroke={color}
                            strokeWidth={stroke}
                            strokeLinecap="round"
                            strokeDasharray={`${circumference} ${circumference}`}
                            fill="none"
                            animatedProps={arcProps}
                        />
                    </G>
                </Svg>
                <View style={styles.centre} pointerEvents="none">
                    {title === undefined ? null : (
                        <YoText
                            variant="title2"
                            tone="secondary"
                            rounded
                            align="center"
                            numberOfLines={1}
                            style={{ maxWidth: diameter * 0.7 }}
                        >
                            {title}
                        </YoText>
                    )}
                    <Animated.View style={pulseStyle}>
                        <Numeral
                            size={Math.round(
                                diameter * (clockText.length > 2 ? 0.3 : 0.4)
                            )}
                            color={final ? color : theme.colors.label.primary}
                            {...defined({
                                testID:
                                    testID === undefined
                                        ? undefined
                                        : `${testID}-seconds`,
                            })}
                            style={{ maxWidth: diameter * 0.78 }}
                        >
                            {clockText}
                        </Numeral>
                    </Animated.View>
                    <YoText
                        variant="title1"
                        color={color}
                        rounded
                        align="center"
                        weight="800"
                    >
                        {phaseWord}
                    </YoText>
                    {caption === undefined ? null : (
                        <YoText
                            variant="title3"
                            tone="secondary"
                            rounded
                            numeric
                            align="center"
                        >
                            {caption}
                        </YoText>
                    )}
                </View>
            </View>
        </Pressable>
    )
}

const styles = StyleSheet.create({
    root: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
    },
    centre: {
        ...StyleSheet.absoluteFill,
        alignItems: 'center',
        justifyContent: 'center',
    },
})
