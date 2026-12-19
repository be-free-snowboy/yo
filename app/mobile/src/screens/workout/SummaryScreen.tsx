import type { PainAnswerResult } from '@yo/application'
import { parseId, type SessionId } from '@yo/domain'
import { Button, Card, StatTile, YoText, useTheme } from '@yo/ui'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { ErrorNotice } from '../../components/ErrorNotice'
import { InvalidRoute } from '../../components/InvalidRoute'
import { ScaleChoice } from '../../components/ScaleChoice'
import { Screen } from '../../components/Screen'
import { useYo } from '../../composition/YoProvider'
import { ko } from '../../copy/ko'
import { useAction } from '../../hooks/useAction'
import { Routes } from '../../navigation/routes'
import { PainFollowUp } from './PainFollowUp'

/**
 * 요약 (spec flow 3): the workout's result, then one tap each for 힘든 정도 (RPE 1–10) and
 * pain right after (0–10). The answer lights the pain traffic light (P3).
 *
 * Nothing is preselected (trial #5, P11): an untouched RPE is skipped — the coach then
 * assumes a moderate effort — and pain is always a real answer. A user who felt fine
 * still finishes with one tap: until a pain point is chosen, the button says
 * "통증 없이 기록하기" and records exactly that.
 */
export function SummaryScreen() {
    const params = useLocalSearchParams<{ sessionId: string }>()
    const id = parseId<'Session'>(params.sessionId ?? '')
    return id.ok ? (
        <Summary sessionId={id.value} />
    ) : (
        <InvalidRoute what="session" raw={params.sessionId} />
    )
}

function Summary({ sessionId }: { readonly sessionId: SessionId }) {
    const app = useYo()
    const router = useRouter()
    const theme = useTheme()
    const action = useAction()
    const finished = (() => {
        const view = app.workout.view()
        return view?.sessionId === sessionId ? view.finished : undefined
    })()
    const [rpe, setRpe] = useState<number | undefined>(undefined)
    const [pain, setPain] = useState<number | undefined>(undefined)
    const [result, setResult] = useState<PainAnswerResult | undefined>(
        undefined
    )

    const save = () =>
        void action
            .run(() =>
                app.workoutSummary.execute({
                    sessionId,
                    // The button said "통증 없이 기록하기" while no point was chosen.
                    painAfter: pain ?? 0,
                    ...(rpe !== undefined ? { rpe } : {}),
                })
            )
            .then((done) => {
                if (done?.ok) setResult(done.value)
            })
    // Back to the tabs underneath the workout modals.
    const close = () => router.dismissTo(Routes.today)

    return (
        <Screen
            testID="summary.screen"
            footer={
                result ? undefined : (
                    <Button
                        title={
                            pain === undefined
                                ? ko.summary.saveNoPain
                                : ko.summary.save
                        }
                        size="large"
                        fullWidth
                        loading={action.pending}
                        onPress={save}
                        testID="summary.save"
                    />
                )
            }
        >
            <YoText variant="largeTitle" rounded accessibilityRole="header">
                {ko.summary.title}
            </YoText>
            {finished ? (
                <View style={[styles.row, { gap: theme.spacing.md }]}>
                    <Card style={styles.flex}>
                        <StatTile
                            label={ko.rings.achievement}
                            value={`${finished.metSets}/${finished.plannedSets}`}
                            tint={theme.colors.ring.achievement.solid}
                            footnote={ko.summary.met(
                                finished.metSets,
                                finished.plannedSets
                            )}
                        />
                    </Card>
                    <Card style={styles.flex}>
                        <StatTile
                            label={ko.rings.volume}
                            value={`${finished.completedSets}/${finished.plannedSets}`}
                            tint={theme.colors.ring.volume.solid}
                            footnote={ko.summary.sets(
                                finished.completedSets,
                                finished.plannedSets
                            )}
                        />
                    </Card>
                </View>
            ) : null}
            {result ? (
                <PainFollowUp result={result} onDone={close} />
            ) : (
                <>
                    <Question title={ko.summary.rpe} hint={ko.summary.rpeHint}>
                        <ScaleChoice
                            accessibilityLabel={ko.summary.rpe}
                            values={RPE_POINTS}
                            selected={rpe}
                            onSelect={setRpe}
                            clearable
                            perRow={5}
                            testID="summary.rpe"
                        />
                        <YoText
                            variant="footnote"
                            tone="secondary"
                            align="center"
                            style={{ marginTop: theme.spacing.sm }}
                        >
                            {ko.summary.rpeOptional}
                        </YoText>
                    </Question>
                    <Question
                        title={ko.summary.pain}
                        hint={ko.summary.painHint}
                    >
                        <ScaleChoice
                            accessibilityLabel={ko.summary.pain}
                            values={PAIN_POINTS}
                            selected={pain}
                            onSelect={setPain}
                            detail={(n) =>
                                n === 0 ? ko.summary.painNone : undefined
                            }
                            perRow={6}
                            testID="summary.pain"
                        />
                    </Question>
                    <YoText variant="footnote" tone="tertiary">
                        {ko.common.notMedicalAdvice}
                    </YoText>
                </>
            )}
            {action.error ? <ErrorNotice error={action.error} /> : null}
        </Screen>
    )
}

export function Question({
    title,
    hint,
    children,
}: {
    readonly title: string
    readonly hint: string
    readonly children: React.ReactNode
}) {
    const theme = useTheme()
    return (
        <Card>
            <View style={[styles.between, { marginBottom: theme.spacing.md }]}>
                <YoText variant="headline">{title}</YoText>
                <YoText variant="footnote" tone="secondary">
                    {hint}
                </YoText>
            </View>
            <View style={styles.center}>{children}</View>
        </Card>
    )
}

const RPE_POINTS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const
const PAIN_POINTS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const

const styles = StyleSheet.create({
    row: { flexDirection: 'row' },
    flex: { flex: 1 },
    between: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'baseline',
    },
    center: { alignItems: 'center' },
})
