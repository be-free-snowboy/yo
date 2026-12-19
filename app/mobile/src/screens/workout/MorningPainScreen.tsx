import type { PainAnswerResult } from '@yo/application'
import { parseId, type SessionId } from '@yo/domain'
import { Button, Stepper, YoText } from '@yo/ui'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useState } from 'react'
import { ErrorNotice } from '../../components/ErrorNotice'
import { InvalidRoute } from '../../components/InvalidRoute'
import { Screen } from '../../components/Screen'
import { useYo } from '../../composition/YoProvider'
import { ko } from '../../copy/ko'
import { useAction } from '../../hooks/useAction'
import { PainFollowUp } from './PainFollowUp'
import { Question } from './SummaryScreen'

/**
 * 다음날 아침 통증 (spec "통증 신호등"): one 0–10 answer the morning after a workout. It
 * re-evaluates the provisional light — not back to baseline means yellow, a rise means
 * red — so next week's goals stay safe (P3).
 */
export function MorningPainScreen() {
    const params = useLocalSearchParams<{ sessionId: string }>()
    const id = parseId<'Session'>(params.sessionId ?? '')
    return id.ok ? (
        <MorningPain sessionId={id.value} />
    ) : (
        <InvalidRoute what="session" raw={params.sessionId} />
    )
}

function MorningPain({ sessionId }: { readonly sessionId: SessionId }) {
    const app = useYo()
    const router = useRouter()
    const action = useAction()
    const [pain, setPain] = useState(0)
    const [result, setResult] = useState<PainAnswerResult | undefined>(
        undefined
    )

    const save = () =>
        void action
            .run(() =>
                app.morningPain.execute({
                    sessionId,
                    pain,
                })
            )
            .then((done) => {
                if (done?.ok) setResult(done.value)
            })

    return (
        <Screen
            testID="morningPain.screen"
            footer={
                result ? undefined : (
                    <Button
                        title={ko.morningPain.save}
                        size="large"
                        fullWidth
                        loading={action.pending}
                        onPress={save}
                        testID="morningPain.save"
                    />
                )
            }
        >
            <YoText variant="title1" rounded accessibilityRole="header">
                {ko.morningPain.title}
            </YoText>
            <YoText variant="body" tone="secondary">
                {ko.morningPain.subtitle}
            </YoText>
            {result ? (
                <PainFollowUp result={result} onDone={() => router.back()} />
            ) : (
                <Question title={ko.summary.pain} hint={ko.summary.painHint}>
                    <Stepper
                        accessibilityLabel={ko.morningPain.title}
                        value={pain}
                        min={0}
                        max={10}
                        size="large"
                        onChange={setPain}
                    />
                </Question>
            )}
            {action.error ? <ErrorNotice error={action.error} /> : null}
        </Screen>
    )
}
