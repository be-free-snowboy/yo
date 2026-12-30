import type { ReviewDecision, ReviewProposal } from '@yo/application'
import { Button, Card, EmptyState, PillBadge, YoText, useTheme } from '@yo/ui'
import { useRouter } from 'expo-router'
import { useEffect, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { ErrorNotice } from '../../components/ErrorNotice'
import { GoalEditor } from '../../components/GoalEditor'
import { LoadingState } from '../../components/LoadingState'
import { RingSummary } from '../../components/RingSummary'
import { Screen } from '../../components/Screen'
import { SectionTitle } from '../../components/SectionTitle'
import { useYo } from '../../composition/YoProvider'
import { ko } from '../../copy/ko'
import { useAction } from '../../hooks/useAction'
import { useQuery } from '../../hooks/useQuery'
import { toReviewModel, type DiffRow } from '../../presentation/review-model'

/**
 * 주간 리뷰 (spec flow 4): last week's rings and feedback, then next week's proposal as
 * "무엇이 왜 바뀌었는지" — each goal before → after with its one-line reason. Nothing
 * changes until 수락 (or 이번 주 목표 유지). 고치기 stores the user's own goal for next
 * week and asks the coach again, which keeps it (except against pain). Accepting offers
 * a backup file (spec "방어 장치").
 */
export function ReviewScreen() {
    const app = useYo()
    const query = useQuery(() => app.prepareReview.execute({}), [app])
    const loaded = query.status === 'ready' ? query.value : undefined
    // The schedule suggestion replaces the loaded proposal locally (still unsaved).
    const [proposal, setProposal] = useState<ReviewProposal | undefined>(loaded)
    // Once taken, the schedule survives a reload after 고치기 (trial #5, P13): the
    // fresh proposal gets the same suggestion applied again.
    const [scheduleTaken, setScheduleTaken] = useState(false)
    useEffect(() => {
        if (!loaded) return setProposal(undefined)
        if (!scheduleTaken || !loaded.review.scheduleSuggestion)
            return setProposal(loaded)
        let current = true
        void app.applyScheduleSuggestion.execute(loaded).then((applied) => {
            if (current) setProposal(applied.ok ? applied.value : loaded)
        })
        return () => {
            current = false
        }
    }, [loaded, app])

    if (query.status === 'loading') return <LoadingState />
    if (query.status === 'failed')
        return (
            <Screen testID="review.screen">
                {query.error.code === 'review.not_due' ? (
                    <EmptyState
                        title={ko.review.notDue}
                        message={ko.review.notDueMessage}
                    />
                ) : (
                    <ErrorNotice error={query.error} onRetry={query.reload} />
                )}
            </Screen>
        )
    if (!proposal) return <LoadingState />
    return (
        <ReviewContent
            proposal={proposal}
            onChange={(next) => {
                setScheduleTaken(true)
                setProposal(next)
            }}
            reload={query.reload}
        />
    )
}

function ReviewContent({
    proposal,
    onChange,
    reload,
}: {
    readonly proposal: ReviewProposal
    readonly onChange: (next: ReviewProposal) => void
    readonly reload: () => void
}) {
    const app = useYo()
    const router = useRouter()
    const theme = useTheme()
    const action = useAction()
    const [editing, setEditing] = useState<string | undefined>(undefined)
    const [decision, setDecision] = useState<ReviewDecision | undefined>(
        undefined
    )
    const model = toReviewModel(proposal)

    const decide = (accept: boolean) =>
        void action
            .run(() =>
                accept
                    ? app.acceptReview.execute(proposal)
                    : app.keepCurrentGoals.execute(proposal)
            )
            .then((done) => {
                if (done?.ok) setDecision(done.value)
                else if (done && !done.ok && done.error.code === 'review.stale')
                    reload()
            })
    const takeSchedule = () =>
        void action
            .run(() => app.applyScheduleSuggestion.execute(proposal))
            .then((done) => {
                if (done?.ok) onChange(done.value)
            })
    const saveEdit = (row: DiffRow, sets: number, target: DiffRow['goal']) =>
        void action
            .run(
                () =>
                    app.editGoal.execute({
                        exerciseId: row.exerciseId,
                        sets,
                        ...(target ? { target: target.target } : {}),
                        effectiveFrom: proposal.weekStart,
                    }),
                { successMessage: ko.exercises.goalSaved }
            )
            .then((done) => {
                if (done?.ok) {
                    setEditing(undefined)
                    reload()
                }
            })
    const exportBackup = () =>
        void action
            .run(() => app.exportBackup.execute({}), {
                successMessage: ({ file }) => ko.backup.exported(file.fileName),
            })
            .then((done) => {
                if (done?.ok) router.back()
            })

    if (decision)
        return (
            <Screen
                testID="review.decided"
                footer={
                    <>
                        <Button
                            title={ko.review.backupNow}
                            size="large"
                            fullWidth
                            loading={action.pending}
                            onPress={exportBackup}
                            testID="review.backup"
                        />
                        <Button
                            title={ko.review.later}
                            variant="plain"
                            fullWidth
                            onPress={() => router.back()}
                        />
                    </>
                }
            >
                <YoText variant="title1" rounded accessibilityRole="header">
                    {ko.review.accepted}
                </YoText>
                <YoText variant="body" tone="secondary">
                    {ko.review.backupOffer}
                </YoText>
            </Screen>
        )

    return (
        <Screen
            testID="review.screen"
            footer={
                <>
                    <Button
                        title={ko.review.accept}
                        size="large"
                        fullWidth
                        haptic="medium"
                        loading={action.pending}
                        onPress={() => decide(true)}
                        testID="review.accept"
                    />
                    <Button
                        title={ko.review.keep}
                        variant="gray"
                        fullWidth
                        disabled={action.pending}
                        onPress={() => decide(false)}
                        testID="review.keep"
                    />
                </>
            }
        >
            <View style={{ gap: theme.spacing.xs }}>
                <YoText variant="title1" rounded accessibilityRole="header">
                    {ko.review.title}
                </YoText>
                <YoText variant="subheadline" tone="secondary">
                    {`${model.weekLabel} · ${model.source}`}
                </YoText>
            </View>
            {model.restart ? (
                <YoText variant="body" color={theme.colors.tone.warning}>
                    {model.restart}
                </YoText>
            ) : null}
            {model.startsNow ? (
                <YoText variant="body" tone="secondary">
                    {ko.review.restartWeek}
                </YoText>
            ) : null}
            <RingSummary title={model.adherence} values={model.rings} />
            <Card title={ko.report.feedback}>
                <View style={{ gap: theme.spacing.sm }}>
                    {model.feedback.map((sentence) => (
                        <YoText key={sentence} variant="body">
                            {sentence}
                        </YoText>
                    ))}
                    {model.recountHints.map((hint) => (
                        <YoText
                            key={hint}
                            variant="footnote"
                            color={theme.colors.system.orange}
                        >
                            {hint}
                        </YoText>
                    ))}
                </View>
            </Card>
            <SectionTitle title={ko.review.subtitle} />
            {model.rows.map((row) => (
                <Card
                    key={row.exerciseId}
                    testID={`review.diff.${row.exerciseId}`}
                    accessibilityLabel={`${row.name}. ${row.before ?? ''} → ${row.after}. ${row.reason}`}
                >
                    <View style={[styles.between, { gap: theme.spacing.sm }]}>
                        <YoText variant="headline">{row.name}</YoText>
                        {row.stopped ? (
                            <PillBadge
                                label={ko.summary.light.red}
                                tone="danger"
                            />
                        ) : row.changed ? (
                            <PillBadge
                                label={
                                    row.removed
                                        ? ko.review.removedBadge
                                        : ko.review.changed
                                }
                                tone="success"
                            />
                        ) : (
                            <PillBadge
                                label={ko.review.noChange}
                                tone="neutral"
                            />
                        )}
                    </View>
                    <YoText
                        variant="title3"
                        rounded
                        numeric
                        style={{ marginTop: theme.spacing.xs }}
                    >
                        {row.before && row.changed
                            ? `${row.before} → ${row.after}`
                            : row.after}
                    </YoText>
                    <YoText
                        variant="subheadline"
                        tone="secondary"
                        style={{ marginTop: theme.spacing.xs }}
                    >
                        {row.reason}
                    </YoText>
                    {row.goal ? (
                        editing === row.exerciseId ? (
                            <View style={{ marginTop: theme.spacing.md }}>
                                <GoalEditor
                                    initial={row.goal}
                                    saving={action.pending}
                                    onSave={(values) =>
                                        saveEdit(row, values.sets, {
                                            sets: values.sets,
                                            target: values.target,
                                        })
                                    }
                                    testID={`review.edit.${row.exerciseId}`}
                                />
                            </View>
                        ) : (
                            <Button
                                title={ko.review.edit}
                                variant="plain"
                                size="small"
                                onPress={() => setEditing(row.exerciseId)}
                                style={styles.start}
                            />
                        )
                    ) : null}
                </Card>
            ))}
            <Card title={ko.review.days}>
                <YoText variant="title3" rounded>
                    {model.days}
                </YoText>
            </Card>
            {model.schedule ? (
                <Card title={ko.review.schedule} testID="review.schedule">
                    <YoText variant="body">{model.schedule.reason}</YoText>
                    <Button
                        title={`${ko.review.takeSchedule} · ${model.schedule.days}`}
                        variant="tinted"
                        onPress={takeSchedule}
                        style={{ marginTop: theme.spacing.md }}
                    />
                </Card>
            ) : null}
        </Screen>
    )
}

const styles = StyleSheet.create({
    between: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
    },
    start: { alignSelf: 'flex-start' },
})
