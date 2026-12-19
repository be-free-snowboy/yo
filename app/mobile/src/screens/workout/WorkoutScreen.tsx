import { Button, IconButton, SetProgress, YoText, useTheme } from '@yo/ui'
import { useRouter } from 'expo-router'
import { useEffect, useRef } from 'react'
import { Alert, StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { ErrorNotice } from '../../components/ErrorNotice'
import { LoadingState } from '../../components/LoadingState'
import { useYo } from '../../composition/YoProvider'
import { ko } from '../../copy/ko'
import { useWorkout } from '../../hooks/useWorkout'
import { Routes } from '../../navigation/routes'
import { toWorkoutModel } from '../../presentation/workout-model'
import { CameraRunScreen } from './CameraRunScreen'
import { TimerRunScreen } from './TimerRunScreen'

/**
 * The running workout (spec "운동 실행"), shown full screen: the timer screen for
 * countdowns (prepare, timed sets, rests) and the camera / tap-count screen for counted
 * sets, switching by themselves as the coach advances. Finishing opens the summary.
 */
export function WorkoutScreen() {
    const app = useYo()
    const router = useRouter()
    const theme = useTheme()
    const insets = useSafeAreaInsets()
    const workout = useWorkout()
    const view = workout.view
    const resumed = useRef(false)

    // Opened without a running workout (e.g. the OS restored this screen): catch up the
    // interrupted one, or leave.
    useEffect(() => {
        if (view || resumed.current) return
        resumed.current = true
        void app.workout.resumeUnfinished().then((r) => {
            if (!r.ok || !r.value) router.replace(Routes.today)
        })
    }, [app, router, view])

    const model = view ? toWorkoutModel(view, workout.lastActive) : undefined
    const finishedId = model?.kind === 'finished' ? model.sessionId : undefined
    useEffect(() => {
        if (finishedId) router.replace(Routes.summary(finishedId))
    }, [finishedId, router])

    if (!view || !model || model.kind === 'finished') return <LoadingState />

    const confirmEnd = () =>
        Alert.alert(ko.workout.end, ko.workout.endConfirm, [
            { text: ko.common.cancel, style: 'cancel' },
            {
                text: ko.workout.end,
                style: 'destructive',
                onPress: workout.end,
            },
        ])

    return (
        <View
            style={[
                styles.fill,
                {
                    backgroundColor: theme.colors.background,
                    paddingTop: insets.top + theme.spacing.sm,
                    paddingBottom: Math.max(insets.bottom, theme.spacing.lg),
                },
            ]}
            testID="workout.screen"
        >
            <View
                style={[styles.header, { paddingHorizontal: theme.spacing.lg }]}
            >
                <View style={styles.flex}>
                    <SetProgress
                        current={view.completedSets}
                        total={view.plannedSets}
                    />
                    {view.minimal ? (
                        <YoText variant="footnote" tone="secondary">
                            {ko.workout.minimal}
                        </YoText>
                    ) : null}
                </View>
                <IconButton
                    icon="close"
                    accessibilityLabel={ko.workout.end}
                    variant="gray"
                    onPress={confirmEnd}
                    testID="workout.end"
                />
            </View>
            {workout.error ? (
                <View style={{ paddingHorizontal: theme.spacing.lg }}>
                    <ErrorNotice error={workout.error} />
                </View>
            ) : null}
            {model.kind === 'timer' ? (
                <TimerRunScreen model={model} workout={workout} />
            ) : (
                <CameraRunScreen model={model} workout={workout} />
            )}
            {view.adjustment ? (
                <YoText variant="footnote" tone="secondary" align="center">
                    {view.adjustment}
                </YoText>
            ) : null}
            <Button
                title={ko.workout.end}
                variant="plain"
                onPress={confirmEnd}
                accessibilityHint={ko.workout.endConfirm}
            />
        </View>
    )
}

const styles = StyleSheet.create({
    fill: { flex: 1 },
    flex: { flex: 1 },
    header: { flexDirection: 'row', alignItems: 'center', gap: 12 },
})
