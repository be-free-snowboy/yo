import { Button, Card, EmptyState, PillBadge, YoText, useTheme } from '@yo/ui'
import { Redirect, useRouter } from 'expo-router'
import { StyleSheet, View } from 'react-native'
import { ErrorNotice } from '../../components/ErrorNotice'
import { LoadingState } from '../../components/LoadingState'
import { RingSummary } from '../../components/RingSummary'
import { Screen } from '../../components/Screen'
import { SectionTitle } from '../../components/SectionTitle'
import { useDevice, useYo } from '../../composition/YoProvider'
import { ko } from '../../copy/ko'
import { useAction } from '../../hooks/useAction'
import { useFocusReload } from '../../hooks/useFocusReload'
import { useQuery } from '../../hooks/useQuery'
import { Routes } from '../../navigation/routes'
import { defined } from '../../presentation/defined'
import { toTodayModel, type TodayModel } from '../../presentation/today-model'

/**
 * 오늘 (spec "화면과 사용자 흐름"): this week's rings, today's exercise cards and one big
 * start button (P1). It also surfaces what needs the user now — an interrupted workout,
 * a finished workout whose summary was never answered (it ended while the app was
 * closed), the next-morning pain question, the weekly review.
 */
export function TodayScreen() {
    const app = useYo()
    const device = useDevice()
    const query = useQuery(
        () => app.today.execute({ cameraAvailable: device.cameraAvailable }),
        [app, device]
    )
    useFocusReload(query.reload)
    if (query.status === 'loading') return <LoadingState />
    if (query.status === 'failed') {
        if (query.error.code === 'app.not_onboarded')
            return <Redirect href={Routes.onboarding} />
        return (
            <Screen>
                <ErrorNotice error={query.error} onRetry={query.reload} />
            </Screen>
        )
    }
    return (
        <TodayContent model={toTodayModel(query.value)} reload={query.reload} />
    )
}

function TodayContent({
    model,
    reload,
}: {
    readonly model: TodayModel
    readonly reload: () => void
}) {
    const app = useYo()
    const device = useDevice()
    const router = useRouter()
    const theme = useTheme()
    const action = useAction()

    const start = (minimal: boolean) =>
        void action
            .run(
                () =>
                    app.workout.start({
                        cameraAvailable: device.cameraAvailable,
                        ...(minimal ? { minimal: true } : {}),
                    }),
                { successHaptic: false }
            )
            .then((done) => {
                if (done?.ok) router.push(Routes.workout)
            })
    const onStart = () =>
        model.askReadiness ? router.push(Routes.readiness) : start(false)
    const resume = () =>
        void action
            .run(() => app.workout.resumeUnfinished())
            .then((done) => {
                if (done?.ok && done.value) router.push(Routes.workout)
                else reload()
            })
    const discard = () =>
        void action.run(() => app.workout.discardUnfinished()).then(reload)

    const hasWork = model.items.length > 0
    const footer = hasWork ? (
        <>
            <Button
                title={model.startLabel}
                size="large"
                fullWidth
                haptic="medium"
                loading={action.pending}
                {...defined({
                    accessibilityHint: model.askReadiness
                        ? ko.today.startHint
                        : undefined,
                })}
                onPress={onStart}
                testID="today.start"
            />
            {model.minimumLabel ? (
                <Button
                    title={model.minimumLabel}
                    variant="gray"
                    fullWidth
                    disabled={action.pending}
                    accessibilityHint={ko.today.minimumHint}
                    onPress={() => start(true)}
                    testID="today.minimum"
                />
            ) : null}
        </>
    ) : model.makeUp ? (
        <Button
            title={model.makeUp.label}
            size="large"
            fullWidth
            haptic="medium"
            accessibilityHint={ko.today.makeUpHint}
            onPress={() => {
                if (model.makeUp)
                    router.push(Routes.readinessFor(model.makeUp.day))
            }}
            testID="today.makeUp"
        />
    ) : undefined

    return (
        <Screen footer={footer} onRefresh={reload} testID="today.screen">
            <YoText variant="subheadline" tone="secondary">
                {model.dateLabel}
            </YoText>
            {model.unfinishedSessionId ? (
                <Card title={ko.today.unfinished}>
                    <YoText variant="subheadline" tone="secondary">
                        {ko.today.unfinishedMessage}
                    </YoText>
                    <View
                        style={[
                            styles.row,
                            {
                                gap: theme.spacing.sm,
                                marginTop: theme.spacing.md,
                            },
                        ]}
                    >
                        <Button
                            title={ko.today.resume}
                            onPress={resume}
                            style={styles.flex}
                        />
                        <Button
                            title={ko.today.discard}
                            variant="gray"
                            onPress={discard}
                            style={styles.flex}
                        />
                    </View>
                </Card>
            ) : null}
            {model.summary ? (
                <Card
                    title={ko.today.summaryDue}
                    titleColor={theme.colors.ring.volume.solid}
                    onPress={() => {
                        if (model.summary)
                            router.push(Routes.summary(model.summary.sessionId))
                    }}
                    accessibilityLabel={`${ko.today.summaryDue}. ${model.summary.detail}. ${ko.today.summaryOpen}`}
                    testID="today.summary"
                >
                    <YoText variant="headline" rounded numeric>
                        {model.summary.detail}
                    </YoText>
                    <YoText variant="subheadline" tone="secondary">
                        {ko.today.summaryDueMessage}
                    </YoText>
                </Card>
            ) : null}
            {model.reviewDue ? (
                <Card
                    title={ko.today.reviewDue}
                    titleColor={theme.colors.ring.achievement.solid}
                    onPress={() => router.push(Routes.review)}
                    accessibilityLabel={`${ko.today.reviewDue}. ${ko.today.reviewOpen}`}
                    testID="today.review"
                >
                    <YoText variant="subheadline" tone="secondary">
                        {ko.today.reviewDueMessage}
                    </YoText>
                </Card>
            ) : null}
            {model.morningPainSessionId ? (
                <Card
                    title={ko.today.morningPain}
                    onPress={() => {
                        if (model.morningPainSessionId)
                            router.push(
                                Routes.morningPain(model.morningPainSessionId)
                            )
                    }}
                    accessibilityLabel={`${ko.today.morningPain} ${ko.today.morningPainOpen}`}
                    testID="today.morningPain"
                >
                    <YoText variant="subheadline" tone="secondary">
                        {ko.today.morningPainMessage}
                    </YoText>
                </Card>
            ) : null}
            {model.painPaused ? (
                <Card testID="today.painPaused">
                    <YoText variant="headline" color={theme.colors.tone.danger}>
                        {model.painPaused}
                    </YoText>
                    <YoText variant="body" tone="secondary">
                        {ko.common.notMedicalAdvice}
                    </YoText>
                </Card>
            ) : null}
            {model.rings ? (
                <RingSummary title={ko.today.weekRings} values={model.rings} />
            ) : null}
            {model.trainedToday ? (
                <YoText variant="headline" color={theme.colors.tone.success}>
                    {ko.today.trainedToday}
                </YoText>
            ) : null}
            {hasWork ? (
                <View style={{ gap: theme.spacing.md }}>
                    <SectionTitle
                        title={ko.today.todaysWorkout}
                        trailing={
                            model.estimatedLabel ? (
                                <YoText variant="subheadline" tone="secondary">
                                    {model.estimatedLabel}
                                </YoText>
                            ) : undefined
                        }
                    />
                    {model.items.map((item) => (
                        <Card
                            key={item.exerciseId}
                            onPress={() =>
                                router.push(Routes.exercise(item.exerciseId))
                            }
                            accessibilityLabel={`${item.name}, ${item.dose}, ${item.badges.map((b) => b.label).join(', ')}`}
                        >
                            <View style={[styles.row, styles.between]}>
                                <YoText variant="headline">{item.name}</YoText>
                                <YoText variant="title3" rounded numeric>
                                    {item.dose}
                                </YoText>
                            </View>
                            <View
                                style={[
                                    styles.row,
                                    {
                                        gap: theme.spacing.xs,
                                        marginTop: theme.spacing.sm,
                                    },
                                ]}
                            >
                                {item.badges.map((badge) => (
                                    <PillBadge
                                        key={badge.label}
                                        label={badge.label}
                                        tone={badge.tone}
                                    />
                                ))}
                            </View>
                        </Card>
                    ))}
                </View>
            ) : (
                <EmptyState
                    title={
                        model.painPaused
                            ? ko.today.painRestDay
                            : model.waitingForReview
                              ? ko.today.reviewFirst
                              : ko.today.restDay
                    }
                    message={
                        model.waitingForReview && !model.painPaused
                            ? ko.today.reviewFirstMessage
                            : ko.today.restDayMessage
                    }
                    icon="figure"
                />
            )}
        </Screen>
    )
}

const styles = StyleSheet.create({
    row: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap' },
    between: { justifyContent: 'space-between' },
    flex: { flex: 1 },
})
