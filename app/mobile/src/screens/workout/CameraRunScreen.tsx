import {
    BigCounter,
    Button,
    RepAdjuster,
    ScalePressable,
    YoText,
    useLongPressGesture,
    useTheme,
} from '@yo/ui'
import { useEffect, useState } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import { useScreenNotification } from '../../components/Notifications'
import { ko } from '../../copy/ko'
import type { WorkoutHandle } from '../../hooks/useWorkout'
import type { CounterModel } from '../../presentation/workout-model'

/**
 * 카메라 실행 (spec): the camera preview while the pose source runs, a count half the
 * screen high, set m/n and the tracking status (인식 중 · 몸이 화면 밖 · 속도 부족). Reps
 * are counted hands-free; the big −/+ fix a miscount. When counting is by hand (no
 * camera, or it was given up on) the whole count area is one tap target. The camera
 * preview and the skeleton lie behind this screen (`WorkoutScreen`), and the coach's one
 * line is shown under the count. Long-press anywhere pauses, a double long press skips. Tracking and
 * missed-rep feedback are shown above the workout while the feedback is current.
 */
export function CameraRunScreen({
    model,
    workout,
}: {
    readonly model: CounterModel
    readonly workout: WorkoutHandle
}) {
    const theme = useTheme()
    // The camera was given up on (or left by choice): it can always be asked for again.
    const canRetryCamera =
        workout.view?.mode === 'camera' && model.tapToCount && !model.paused
    useScreenNotification(
        model.paused
            ? undefined
            : model.rejectedNotice
              ? { message: model.rejectedNotice, tone: 'info' }
              : model.status
    )
    const onLongPress = useLongPressGesture({
        onLongPress: workout.togglePause,
        onDoubleLongPress: workout.skip,
        windowMs: theme.touch.doubleLongPressWindowMs,
    })
    const counter = (
        <BigCounter
            value={model.count}
            {...(model.target !== undefined ? { target: model.target } : {})}
            label={ko.workout.reps}
            color={
                model.paused
                    ? theme.colors.phase.paused
                    : theme.colors.phase.work
            }
            testID="workout.count"
        />
    )
    return (
        <Pressable
            style={styles.fill}
            onLongPress={onLongPress}
            delayLongPress={theme.touch.longPressMs}
            accessibilityHint={ko.workout.longPressHint}
            accessibilityActions={[
                { name: 'magicTap', label: ko.workout.pause },
                { name: 'escape', label: ko.workout.skip },
            ]}
            onAccessibilityAction={(event) => {
                if (event.nativeEvent.actionName === 'magicTap')
                    workout.togglePause()
                if (event.nativeEvent.actionName === 'escape') workout.skip()
            }}
            testID="workout.camera"
        >
            <View style={[styles.title, { gap: theme.spacing.xs }]}>
                <YoText
                    variant="title1"
                    rounded
                    align="center"
                    accessibilityRole="header"
                >
                    {model.title}
                </YoText>
                {model.setLabel ? (
                    <YoText
                        variant="title3"
                        rounded
                        numeric
                        tone="secondary"
                        align="center"
                    >
                        {model.setLabel}
                    </YoText>
                ) : null}
                {model.paused ? (
                    <YoText variant="footnote" tone="secondary">
                        {ko.workout.paused}
                    </YoText>
                ) : null}
            </View>
            <View style={styles.center}>
                {model.tapToCount ? (
                    <ScalePressable
                        haptic="medium"
                        onPress={workout.tap}
                        accessibilityRole="button"
                        accessibilityLabel={ko.workout.tap}
                        accessibilityHint={ko.workout.tapHint}
                        style={[
                            styles.tapArea,
                            { minHeight: theme.touch.largeTarget * 3 },
                        ]}
                        testID="workout.tap"
                    >
                        {counter}
                        <YoText
                            variant="headline"
                            tone="secondary"
                            align="center"
                        >
                            {ko.workout.tap}
                        </YoText>
                    </ScalePressable>
                ) : (
                    <>
                        {model.coach?.startsAt !== undefined ? (
                            <SetCountdown startsAt={model.coach.startsAt} />
                        ) : (
                            counter
                        )}
                        {model.coach ? (
                            <YoText
                                variant="largeTitle"
                                rounded
                                align="center"
                                accessibilityLiveRegion="polite"
                                style={{
                                    color:
                                        model.coach.tone === 'correct'
                                            ? theme.colors.tone.warning
                                            : model.coach.tone === 'good'
                                              ? theme.colors.tone.success
                                              : theme.colors.label.primary,
                                }}
                                testID="workout.coach"
                            >
                                {model.coach.text}
                            </YoText>
                        ) : null}
                    </>
                )}
            </View>
            <View style={{ padding: theme.spacing.lg, gap: theme.spacing.lg }}>
                <RepAdjuster
                    onAdjust={workout.adjust}
                    canDecrement={model.count > 0}
                    labels={{ decrement: '1회 빼기', increment: '1회 더하기' }}
                >
                    <YoText variant="footnote" tone="tertiary" align="center">
                        {ko.workout.longPressHint}
                    </YoText>
                </RepAdjuster>
                {canRetryCamera ? (
                    <Button
                        title={ko.workout.retryCamera}
                        variant="plain"
                        fullWidth
                        onPress={workout.retryCamera}
                        testID="workout.retryCamera"
                    />
                ) : null}
                <Button
                    title={ko.workout.complete}
                    size="large"
                    fullWidth
                    haptic="heavy"
                    onPress={workout.completeSet}
                    testID="workout.complete"
                />
            </View>
        </Pressable>
    )
}

/** "3, 2, 1" of a set that starts by itself, computed from its deadline (invariant 6). */
function SetCountdown({ startsAt }: { readonly startsAt: number }) {
    const theme = useTheme()
    const [now, setNow] = useState(() => Date.now())
    useEffect(() => {
        const timer = setInterval(() => setNow(Date.now()), 100)
        return () => clearInterval(timer)
    }, [])
    return (
        <BigCounter
            value={Math.max(1, Math.ceil((startsAt - now) / 1000))}
            label={ko.workout.startsIn}
            color={theme.colors.phase.prepare}
            testID="workout.countdown"
        />
    )
}

const styles = StyleSheet.create({
    fill: { flex: 1 },
    title: { alignItems: 'center', paddingTop: 8 },
    center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
    tapArea: {
        alignSelf: 'stretch',
        alignItems: 'center',
        justifyContent: 'center',
    },
})
