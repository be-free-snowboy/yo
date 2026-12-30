import {
    CircularTimer,
    IconButton,
    YoText,
    useTheme,
    type TimerLabels,
} from '@yo/ui'
import { StyleSheet, View } from 'react-native'
import { ko } from '../../copy/ko'
import type { WorkoutHandle } from '../../hooks/useWorkout'
import type { TimerModel } from '../../presentation/workout-model'

const LABELS: TimerLabels = {
    prepare: ko.workout.prepare,
    work: ko.workout.work,
    rest: ko.workout.rest,
    paused: ko.workout.paused,
    remaining: (s) => `남은 시간 ${s}초`,
    toggleAction: `${ko.workout.pause} / ${ko.workout.resume}`,
    skipAction: ko.workout.skip,
}

/**
 * 타이머 실행 (spec): a ring that fills the screen, the seconds left in the middle — work
 * green, rest blue — readable from 2–3 m. Long-press anywhere pauses, a double long
 * press skips (sweaty hands); the 64-pt buttons do the same for anyone who prefers them.
 */
export function TimerRunScreen({
    model,
    workout,
}: {
    readonly model: TimerModel
    readonly workout: WorkoutHandle
}) {
    const theme = useTheme()
    const paused = model.paused !== undefined
    return (
        <View style={styles.fill} testID="workout.timer">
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
            <View style={styles.center}>
                <CircularTimer
                    phase={model.phase}
                    endsAt={model.endsAt}
                    durationMs={model.durationMs}
                    {...(model.paused ? { paused: model.paused } : {})}
                    caption={model.caption}
                    onLongPress={workout.togglePause}
                    onDoubleLongPress={workout.skip}
                    labels={LABELS}
                    testID="workout.timer.ring"
                />
            </View>
            <YoText variant="footnote" tone="tertiary" align="center">
                {ko.workout.longPressHint}
            </YoText>
            <View
                style={[
                    styles.controls,
                    { gap: theme.spacing.xxl, padding: theme.spacing.lg },
                ]}
            >
                <IconButton
                    icon={paused ? 'play' : 'pause'}
                    size="large"
                    variant="gray"
                    haptic="medium"
                    accessibilityLabel={
                        paused ? ko.workout.resume : ko.workout.pause
                    }
                    onPress={workout.togglePause}
                    testID="workout.pause"
                />
                <IconButton
                    icon="forward"
                    size="large"
                    variant="gray"
                    haptic="medium"
                    accessibilityLabel={ko.workout.skip}
                    onPress={workout.skip}
                    testID="workout.skip"
                />
            </View>
        </View>
    )
}

const styles = StyleSheet.create({
    fill: { flex: 1 },
    title: { alignItems: 'center', paddingTop: 8 },
    center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
    controls: { flexDirection: 'row', justifyContent: 'center' },
})
