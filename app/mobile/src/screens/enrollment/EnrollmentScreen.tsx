import { AppErrors, type ExerciseSummary } from '@yo/application'
import { Result, type CameraView } from '@yo/domain'
import {
    Button,
    Card,
    EmptyState,
    IconButton,
    ListRow,
    SegmentedControl,
    StatusBanner,
    Stepper,
    YoText,
    useTheme,
} from '@yo/ui'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useEffect, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { PoseCameraView } from '../../adapters/pose'
import { ErrorNotice } from '../../components/ErrorNotice'
import { LoadingState } from '../../components/LoadingState'
import { Screen } from '../../components/Screen'
import { useDevice, useYo } from '../../composition/YoProvider'
import { ko } from '../../copy/ko'
import { useAction } from '../../hooks/useAction'
import { useQuery } from '../../hooks/useQuery'
import {
    EnrollmentFlow,
    type EnrollmentStep,
} from '../../presentation/enrollment-flow'

/**
 * 동작 등록 (spec flow 2 and "동작 등록"): record one reference clip (only skeleton frames
 * are kept — no video, invariant 1), let the app pick the signal and thresholds, then do
 * five real reps to confirm the count. A library starter skips the clip: the 5-rep
 * trial calibrates it to the user's own range. Nothing is saved until a trial matches.
 */
export function EnrollmentScreen() {
    const app = useYo()
    const device = useDevice()
    const { exerciseId } = useLocalSearchParams<{ exerciseId: string }>()
    const query = useQuery(async () => {
        const list = await app.exercises.execute()
        if (!list.ok) return Result.err(list.error)
        const found = list.value.find((s) => s.exercise.id === exerciseId)
        return found
            ? Result.ok(found)
            : Result.err(AppErrors.notFound('exercise', exerciseId))
    }, [app, exerciseId])
    if (query.status === 'loading') return <LoadingState />
    if (query.status === 'failed')
        return (
            <Screen>
                <CloseButton />
                <ErrorNotice error={query.error} onRetry={query.reload} />
            </Screen>
        )
    if (!device.cameraAvailable)
        return (
            <Screen testID="enrollment.noCamera">
                <CloseButton />
                <EmptyState
                    title={ko.enrollment.title}
                    message={ko.enrollment.noCamera}
                    icon="figure"
                />
                <YoText variant="footnote" tone="tertiary" align="center">
                    {ko.enrollment.privacy}
                </YoText>
            </Screen>
        )
    return <Enrollment summary={query.value} />
}

function Enrollment({ summary }: { readonly summary: ExerciseSummary }) {
    const app = useYo()
    const router = useRouter()
    const theme = useTheme()
    const action = useAction()
    const exerciseId = summary.exercise.id
    const [step, setStep] = useState<EnrollmentStep>(() =>
        EnrollmentFlow.initial(summary.needsTrial)
    )
    const [triedViews, setTriedViews] = useState<readonly CameraView[]>([])
    const [repsGoal, setRepsGoal] = useState(
        summary.goal?.target.type !== 'reps'
    )
    const [reps, setReps] = useState(10)
    const recorder = app.recorder

    // Leaving mid-recording must stop the camera.
    useEffect(
        () => () => {
            if (recorder.isRecording) void recorder.stop()
        },
        [recorder]
    )

    const record = (next: EnrollmentStep) =>
        void action
            .run(
                async () => {
                    await recorder.start()
                    return Result.ok(next)
                },
                { successHaptic: false }
            )
            .then((done) => {
                if (done?.ok) setStep(done.value)
            })

    const finishReference = (view: CameraView) =>
        void action
            .run(async () => {
                const frames = await recorder.stop()
                return app.analyzeReferenceClip.execute({
                    exerciseId,
                    frames,
                    view,
                })
            })
            .then((done) => {
                if (done?.ok) {
                    setTriedViews([...triedViews, view])
                    setStep({
                        kind: 'readyForTrial',
                        draft: done.value.best,
                        proposal: done.value,
                    })
                }
            })

    const finishTrial = (
        current: Extract<EnrollmentStep, { kind: 'trialRunning' }>
    ) =>
        void action
            .run(async () => {
                const frames = await recorder.stop()
                return app.motionTrial.execute({
                    exerciseId,
                    frames,
                    ...(current.draft ? { draft: current.draft } : {}),
                    ...(current.proposal ? { proposal: current.proposal } : {}),
                    triedViews,
                })
            })
            .then((done) => {
                if (done?.ok) setStep({ kind: 'trialDone', result: done.value })
            })

    const save = (
        draft: NonNullable<
            Extract<
                EnrollmentStep,
                { kind: 'trialDone' }
            >['result']['draftToSave']
        >
    ) =>
        void action
            .run(() =>
                app.saveMotionTemplate.execute({
                    exerciseId,
                    draft,
                    ...(repsGoal ? { repsGoal: { reps } } : {}),
                })
            )
            .then((done) => {
                if (done?.ok) setStep({ kind: 'saved' })
            })

    const camera =
        step.kind === 'recordingReference' || step.kind === 'trialRunning'

    return (
        <Screen testID={`enrollment.${step.kind}`}>
            <View style={[styles.titleRow, { gap: theme.spacing.md }]}>
                <YoText
                    variant="title1"
                    rounded
                    accessibilityRole="header"
                    style={styles.fill}
                >
                    {`${summary.exercise.name} · ${ko.enrollment.title}`}
                </YoText>
                <CloseButton />
            </View>
            {action.error ? <ErrorNotice error={action.error} /> : null}
            {camera ? (
                <View
                    style={[styles.camera, { borderRadius: theme.radii.card }]}
                >
                    <PoseCameraView
                        style={styles.fill}
                        testID="enrollment.camera"
                    />
                    <View style={styles.overlay}>
                        <StatusBanner
                            tone="info"
                            message={ko.enrollment.recording}
                        />
                    </View>
                </View>
            ) : null}
            {step.kind === 'setup' ? (
                <Card title={ko.enrollment.setupTitle}>
                    <View style={{ gap: theme.spacing.md }}>
                        <YoText variant="body" tone="secondary">
                            {ko.enrollment.setup}
                        </YoText>
                        <SegmentedControl<CameraView>
                            accessibilityLabel={ko.enrollment.setupTitle}
                            segments={[
                                {
                                    value: 'side',
                                    label: ko.enrollment.viewSide,
                                },
                                {
                                    value: 'front',
                                    label: ko.enrollment.viewFront,
                                },
                            ]}
                            value={step.view}
                            onChange={(view) =>
                                setStep({ kind: 'setup', view })
                            }
                        />
                        <YoText variant="subheadline" tone="secondary">
                            {ko.enrollment.recordHint}
                        </YoText>
                        <Button
                            title={ko.enrollment.recordReference}
                            size="large"
                            loading={action.pending}
                            onPress={() =>
                                record({
                                    kind: 'recordingReference',
                                    view: step.view,
                                })
                            }
                            testID="enrollment.record"
                        />
                    </View>
                </Card>
            ) : null}
            {step.kind === 'recordingReference' ? (
                <Button
                    title={ko.enrollment.stopRecording}
                    size="large"
                    haptic="heavy"
                    loading={action.pending}
                    onPress={() => finishReference(step.view)}
                    testID="enrollment.stopReference"
                />
            ) : null}
            {step.kind === 'readyForTrial' ? (
                <Card title={ko.enrollment.trialTitle}>
                    <View style={{ gap: theme.spacing.md }}>
                        <YoText variant="body" tone="secondary">
                            {ko.enrollment.trialHint}
                        </YoText>
                        <Button
                            title={ko.enrollment.startTrial}
                            size="large"
                            loading={action.pending}
                            onPress={() =>
                                record({
                                    kind: 'trialRunning',
                                    ...(step.draft
                                        ? { draft: step.draft }
                                        : {}),
                                    ...(step.proposal
                                        ? { proposal: step.proposal }
                                        : {}),
                                })
                            }
                            testID="enrollment.startTrial"
                        />
                    </View>
                </Card>
            ) : null}
            {step.kind === 'trialRunning' ? (
                <Button
                    title={ko.enrollment.stopTrial}
                    size="large"
                    haptic="heavy"
                    loading={action.pending}
                    onPress={() => finishTrial(step)}
                    testID="enrollment.stopTrial"
                />
            ) : null}
            {step.kind === 'trialDone' ? (
                <Card
                    title={ko.enrollment.counted(
                        step.result.trial.counted,
                        step.result.trial.expected
                    )}
                >
                    <View style={{ gap: theme.spacing.md }}>
                        <StatusBanner
                            tone={
                                step.result.draftToSave ? 'success' : 'warning'
                            }
                            message={EnrollmentFlow.adviceText(step.result)}
                        />
                        {step.result.draftToSave ? (
                            <>
                                <ListRow
                                    title={ko.enrollment.repsGoal}
                                    subtitle={ko.enrollment.repsGoalHint}
                                    switchValue={repsGoal}
                                    onSwitchChange={setRepsGoal}
                                />
                                {repsGoal ? (
                                    <Stepper
                                        accessibilityLabel={ko.exercises.reps}
                                        value={reps}
                                        min={1}
                                        max={99}
                                        format={(n) => `${n}회`}
                                        onChange={setReps}
                                        style={styles.center}
                                    />
                                ) : null}
                                <Button
                                    title={ko.enrollment.save}
                                    size="large"
                                    loading={action.pending}
                                    onPress={() => {
                                        const draft = step.result.draftToSave
                                        if (draft) save(draft)
                                    }}
                                    testID="enrollment.save"
                                />
                            </>
                        ) : (
                            <Button
                                title={ko.enrollment.tryAgain}
                                variant="tinted"
                                onPress={() =>
                                    setStep(
                                        EnrollmentFlow.afterFailure(step.result)
                                    )
                                }
                            />
                        )}
                    </View>
                </Card>
            ) : null}
            {step.kind === 'saved' ? (
                <>
                    <StatusBanner
                        tone="success"
                        message={ko.enrollment.saved}
                        size="large"
                    />
                    <Button
                        title={ko.common.done}
                        size="large"
                        onPress={() => router.back()}
                    />
                </>
            ) : null}
            <YoText variant="footnote" tone="tertiary">
                {ko.enrollment.privacy}
            </YoText>
        </Screen>
    )
}

/**
 * The flow is a full-screen modal (no swipe to dismiss on iOS): every state has a way
 * out. Leaving mid-recording stops the camera (the recorder's unmount effect); nothing
 * is saved before 템플릿 저장.
 */
function CloseButton() {
    const router = useRouter()
    return (
        <IconButton
            icon="close"
            variant="gray"
            accessibilityLabel={ko.common.close}
            onPress={() => router.back()}
            style={styles.end}
            testID="enrollment.close"
        />
    )
}

const styles = StyleSheet.create({
    titleRow: { flexDirection: 'row', alignItems: 'center' },
    end: { alignSelf: 'flex-end' },
    camera: { height: 360, overflow: 'hidden' },
    fill: { flex: 1 },
    overlay: { position: 'absolute', top: 12, left: 12, right: 12 },
    center: { alignSelf: 'center' },
})
