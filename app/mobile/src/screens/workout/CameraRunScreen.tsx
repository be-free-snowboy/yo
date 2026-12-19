import {
    BigCounter,
    Button,
    RepAdjuster,
    ScalePressable,
    StatusBanner,
    YoText,
    useLongPressGesture,
    useTheme,
} from '@yo/ui'
import { Pressable, StyleSheet, View } from 'react-native'
import { PoseCameraView } from '../../adapters/pose'
import { ko } from '../../copy/ko'
import type { WorkoutHandle } from '../../hooks/useWorkout'
import type { CounterModel } from '../../presentation/workout-model'

/**
 * 카메라 실행 (spec): the camera preview while the pose source runs, a count half the
 * screen high, set m/n and the tracking status (인식 중 · 몸이 화면 밖 · 속도 부족). Reps
 * are counted hands-free; the big −/+ fix a miscount. When counting is by hand (no
 * calibrated template yet, or the camera fell back) the whole count area is one tap
 * target. Long-press anywhere pauses, a double long press skips. A movement the camera
 * did not count shows by the ±1 for a few seconds, so a real rep is one tap away
 * (trial #5, P8).
 */
export function CameraRunScreen({
    model,
    workout,
}: {
    readonly model: CounterModel
    readonly workout: WorkoutHandle
}) {
    const theme = useTheme()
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
            {model.cameraLive ? (
                <PoseCameraView
                    style={styles.camera}
                    testID="workout.cameraView"
                />
            ) : null}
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
            </View>
            <View
                style={[styles.status, { paddingHorizontal: theme.spacing.lg }]}
            >
                {model.paused ? (
                    <StatusBanner
                        tone="neutral"
                        message={ko.workout.paused}
                        size="large"
                    />
                ) : model.status ? (
                    <StatusBanner
                        tone={model.status.tone}
                        message={model.status.message}
                        size="large"
                    />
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
                    counter
                )}
            </View>
            <View style={{ padding: theme.spacing.lg, gap: theme.spacing.lg }}>
                {model.rejectedNotice ? (
                    <StatusBanner
                        tone="info"
                        icon="plus"
                        size="regular"
                        message={model.rejectedNotice}
                        testID="workout.rejected"
                    />
                ) : null}
                <RepAdjuster
                    onAdjust={workout.adjust}
                    canDecrement={model.count > 0}
                    labels={{ decrement: '1회 빼기', increment: '1회 더하기' }}
                >
                    <YoText variant="footnote" tone="tertiary" align="center">
                        {ko.workout.longPressHint}
                    </YoText>
                </RepAdjuster>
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

const styles = StyleSheet.create({
    fill: { flex: 1 },
    camera: { ...StyleSheet.absoluteFill, opacity: 0.55 },
    title: { alignItems: 'center', paddingTop: 8 },
    status: { minHeight: 56, justifyContent: 'center' },
    center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
    tapArea: {
        alignSelf: 'stretch',
        alignItems: 'center',
        justifyContent: 'center',
    },
})
