import { Button, IconButton, SetProgress, YoText, useTheme } from '@yo/ui'
import { useRouter } from 'expo-router'
import { useEffect, useRef } from 'react'
import { Alert, StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import {
    PoseCameraView,
    usePoseCameraPermission,
    usePoseCameraState,
} from '../../adapters/pose'
import { LoadingState } from '../../components/LoadingState'
import { useYo } from '../../composition/YoProvider'
import { ko } from '../../copy/ko'
import { useWorkout } from '../../hooks/useWorkout'
import { Routes } from '../../navigation/routes'
import { isCameraSet, toWorkoutModel } from '../../presentation/workout-model'
import { CameraPermissionPrompt } from './CameraPermissionPrompt'
import { CameraRunScreen } from './CameraRunScreen'
import { SkeletonOverlay } from './SkeletonOverlay'
import { TimerRunScreen } from './TimerRunScreen'

/**
 * The running workout (spec "운동 실행"), shown full screen: the timer screen for
 * countdowns (prepare, timed sets, rests) and the camera / tap-count screen for counted
 * sets, switching by themselves as the coach advances. Finishing opens the summary.
 *
 * The voice toggle sits in the header, in the same place on both run screens. A camera
 * set that starts without camera access shows the permission prompt in place of the
 * counter, and the workout waits (paused) until the user allows the camera or chooses
 * to count by tapping (trial #5, P9).
 */
export function WorkoutScreen() {
    const app = useYo()
    const router = useRouter()
    const theme = useTheme()
    const insets = useSafeAreaInsets()
    const workout = useWorkout()
    const view = workout.view
    const resumed = useRef(false)
    const permission = usePoseCameraPermission()
    const cameraIssue = usePoseCameraState().issue
    const needsPermission =
        view !== undefined &&
        isCameraSet(view, workout.lastActive) &&
        permission.status !== 'granted'
    // The workout this screen paused to ask for the camera; resumed once answered.
    const waitingForCamera = useRef(false)
    useEffect(() => {
        if (!view) return
        if (
            needsPermission &&
            view.phase === 'work' &&
            !waitingForCamera.current
        ) {
            waitingForCamera.current = true
            workout.pause()
        } else if (!needsPermission && waitingForCamera.current) {
            waitingForCamera.current = false
            if (view.phase === 'paused') workout.resume()
        }
    }, [needsPermission, view, workout])

    // Opened without a running workout (e.g. the OS restored this screen): catch up the
    // interrupted one, or leave.
    useEffect(() => {
        if (view || resumed.current) return
        resumed.current = true
        void app.workout.resumeUnfinished().then((r) => {
            if (!r.ok || !r.value) router.replace(Routes.today)
        })
    }, [app, router, view])

    const model = view
        ? toWorkoutModel(view, workout.lastActive, cameraIssue)
        : undefined
    const finishedId = model?.kind === 'finished' ? model.sessionId : undefined
    useEffect(() => {
        if (finishedId) router.replace(Routes.summary(finishedId))
    }, [finishedId, router])

    if (!view || !model || model.kind === 'finished') return <LoadingState />

    const cameraLive = model.kind === 'counter' && model.cameraLive
    const cameraMounted =
        permission.status === 'granted' && (cameraLive || view.cameraOpen)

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
            {/* One camera for the whole workout: opened early and kept through the rests, so
                a set never waits for it. Only a counted set shows it. */}
            {cameraMounted ? (
                <View
                    style={[
                        StyleSheet.absoluteFill,
                        { opacity: cameraLive ? 1 : 0 },
                    ]}
                    pointerEvents="none"
                >
                    <PoseCameraView
                        style={styles.camera}
                        warm
                        testID={
                            cameraLive
                                ? 'workout.cameraView'
                                : 'workout.cameraWarm'
                        }
                    />
                    {cameraLive ? (
                        <SkeletonOverlay live={workout.live} />
                    ) : null}
                </View>
            ) : null}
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
                    icon={view.voice ? 'speaker' : 'speakerSlash'}
                    size="large"
                    variant="gray"
                    haptic="selection"
                    accessibilityLabel={
                        view.voice ? ko.workout.voiceOn : ko.workout.voiceOff
                    }
                    accessibilityHint={ko.workout.voiceHint}
                    onPress={() => workout.setVoice(!view.voice)}
                    testID="workout.voice"
                />
                <IconButton
                    icon="close"
                    accessibilityLabel={ko.workout.end}
                    variant="gray"
                    onPress={confirmEnd}
                    testID="workout.end"
                />
            </View>
            {needsPermission ? (
                <CameraPermissionPrompt
                    permission={permission}
                    onCountByHand={workout.countByHand}
                />
            ) : model.kind === 'timer' ? (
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
    camera: { ...StyleSheet.absoluteFill, opacity: 0.55 },
    header: { flexDirection: 'row', alignItems: 'center', gap: 12 },
})
