import type { PainAnswerResult } from '@yo/application'
import type { ExerciseId } from '@yo/domain'
import { Button, Card, TrafficLight, YoText, useTheme } from '@yo/ui'
import { useState } from 'react'
import { View } from 'react-native'
import { ChoiceChips } from '../../components/ChoiceChips'
import { useYo } from '../../composition/YoProvider'
import { ko } from '../../copy/ko'
import { useAction } from '../../hooks/useAction'

/**
 * The pain traffic light after an answer (P3): the lamp and its one-line reason, the
 * "전문가 상담" advice on red, and — when not green — "어느 운동이 아팠나요?", which scopes
 * the light to the exercises named (unanswered, it applies to the whole session; the
 * screen never sends an empty answer, which would mean "none of them hurt").
 */
export function PainFollowUp({
    result,
    onDone,
}: {
    readonly result: PainAnswerResult
    readonly onDone: () => void
}) {
    const app = useYo()
    const theme = useTheme()
    const action = useAction()
    const [painful, setPainful] = useState<readonly ExerciseId[]>([])
    const [asked, setAsked] = useState(result.askWhichExercises)
    const verdict = result.verdict

    // Nothing chosen: the light stays on the whole workout, as the hint says. An empty
    // list would tell the use case "none of them hurt" and turn red into green (P3).
    const confirm = () =>
        painful.length === 0
            ? setAsked(false)
            : void action
                  .run(() =>
                      app.painfulExercises.execute({
                          sessionId: result.sessionId,
                          exerciseIds: painful,
                      })
                  )
                  .then((done) => {
                      if (done?.ok) setAsked(false)
                  })

    return (
        <View style={{ gap: theme.spacing.lg }} testID="pain.followUp">
            <TrafficLight
                light={verdict.light}
                label={ko.summary.light[verdict.light]}
                description={verdict.reason}
                names={ko.summary.light}
            />
            {verdict.seekAdvice ? (
                <Card>
                    <YoText variant="headline" color={theme.colors.tone.danger}>
                        {ko.summary.seekAdvice}
                    </YoText>
                    <YoText variant="body" tone="secondary">
                        {ko.common.notMedicalAdvice}
                    </YoText>
                </Card>
            ) : null}
            {asked ? (
                <View style={{ gap: theme.spacing.md }}>
                    <YoText variant="title3" accessibilityRole="header">
                        {ko.summary.whichHurt}
                    </YoText>
                    <YoText variant="subheadline" tone="secondary">
                        {ko.summary.whichHurtHint}
                    </YoText>
                    <ChoiceChips<ExerciseId>
                        mode="multiple"
                        accessibilityLabel={ko.summary.whichHurt}
                        choices={result.performedExercises.map((e) => ({
                            value: e.exerciseId,
                            label: e.name,
                        }))}
                        selected={painful}
                        onToggle={(id) =>
                            setPainful(
                                painful.includes(id)
                                    ? painful.filter((p) => p !== id)
                                    : [...painful, id]
                            )
                        }
                    />
                    <Button
                        title={
                            painful.length > 0
                                ? ko.summary.confirmPainful
                                : ko.summary.applyToAll
                        }
                        loading={action.pending}
                        onPress={confirm}
                        testID="pain.confirm"
                    />
                </View>
            ) : (
                <Button
                    title={ko.summary.done}
                    size="large"
                    fullWidth
                    onPress={onDone}
                    testID="pain.done"
                />
            )}
        </View>
    )
}
