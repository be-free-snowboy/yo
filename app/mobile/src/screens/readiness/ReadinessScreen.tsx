import type { ReadinessDraft } from '@yo/ui'
import {
    Button,
    Card,
    ReadinessPicker,
    StatusBanner,
    YoText,
    useTheme,
} from '@yo/ui'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { Weekdays } from '@yo/domain'
import { useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { ErrorNotice } from '../../components/ErrorNotice'
import { Screen } from '../../components/Screen'
import { useDevice, useYo } from '../../composition/YoProvider'
import { ko } from '../../copy/ko'
import { useAction } from '../../hooks/useAction'
import { Routes } from '../../navigation/routes'
import {
    toReadinessModel,
    type ReadinessModel,
} from '../../presentation/readiness-model'

/**
 * 오늘 컨디션 체크 (P2): sleep, fatigue and pain in three taps, then today's workout
 * adjusted to them — fewer sets or an easier variant, and the 5-minute version on a
 * poor day. Goals are never changed by it; the answers are stored with the session.
 */
export function ReadinessScreen() {
    const app = useYo()
    const device = useDevice()
    const router = useRouter()
    const theme = useTheme()
    const check = useAction()
    const start = useAction()
    const [draft, setDraft] = useState<ReadinessDraft>({
        sleep: null,
        fatigue: null,
        pain: 0,
    })
    const [model, setModel] = useState<ReadinessModel | undefined>(undefined)
    const answered = draft.sleep !== null && draft.fatigue !== null
    // A missed planned day made up today (오늘's "놓친 … 운동 하기", final trial F4).
    const params = useLocalSearchParams<{ planDay?: string }>()
    const parsedDay = params.planDay
        ? Weekdays.parse(params.planDay)
        : undefined
    const planDay = parsedDay?.ok ? { planDay: parsedDay.value } : {}
    const answers = () => ({
        sleep: draft.sleep ?? 1,
        fatigue: draft.fatigue ?? 1,
        pain: draft.pain,
    })

    const assess = () =>
        void check
            .run(
                () =>
                    app.checkReadiness.execute({
                        ...answers(),
                        ...planDay,
                        cameraAvailable: device.cameraAvailable,
                    }),
                { successHaptic: false }
            )
            .then((done) => {
                if (done?.ok) setModel(toReadinessModel(done.value))
            })
    const begin = (minimal: boolean) =>
        void start
            .run(() =>
                app.workout.start({
                    cameraAvailable: device.cameraAvailable,
                    readiness: answers(),
                    ...planDay,
                    ...(minimal ? { minimal: true } : {}),
                })
            )
            .then((done) => {
                if (done?.ok) router.replace(Routes.workout)
            })

    const footer = model ? (
        model.minimumLabel ? (
            <>
                <Button
                    title={model.minimumLabel}
                    size="large"
                    fullWidth
                    haptic="medium"
                    loading={start.pending}
                    onPress={() => begin(true)}
                    testID="readiness.startMinimum"
                />
                <Button
                    title={ko.readiness.startFull}
                    variant="gray"
                    fullWidth
                    disabled={start.pending}
                    onPress={() => begin(false)}
                />
            </>
        ) : (
            <Button
                title={ko.readiness.start}
                size="large"
                fullWidth
                haptic="medium"
                loading={start.pending}
                onPress={() => begin(false)}
                testID="readiness.start"
            />
        )
    ) : (
        <Button
            title={ko.readiness.check}
            size="large"
            fullWidth
            disabled={!answered}
            loading={check.pending}
            onPress={assess}
            testID="readiness.check"
        />
    )

    return (
        <Screen footer={footer} testID="readiness.screen">
            <View style={{ gap: theme.spacing.xs }}>
                <YoText variant="title1" rounded accessibilityRole="header">
                    {ko.readiness.title}
                </YoText>
                <YoText variant="subheadline" tone="secondary">
                    {ko.readiness.subtitle}
                </YoText>
            </View>
            <ReadinessPicker
                value={draft}
                onChange={(next) => {
                    setDraft(next)
                    setModel(undefined)
                }}
            />
            {check.error ? <ErrorNotice error={check.error} /> : null}
            {start.error ? <ErrorNotice error={start.error} /> : null}
            {model ? (
                <View
                    style={{ gap: theme.spacing.md }}
                    testID="readiness.result"
                >
                    <StatusBanner
                        tone={model.tone}
                        message={`${model.headline} · ${model.reason}`}
                    />
                    <Card
                        title={`${ko.readiness.adjusted} · ${model.estimatedLabel}`}
                    >
                        {model.rows.map((row) => (
                            <View
                                key={row.key}
                                style={[
                                    styles.row,
                                    { paddingVertical: theme.spacing.xs },
                                ]}
                            >
                                <View style={styles.flex}>
                                    <YoText variant="headline">
                                        {row.name}
                                    </YoText>
                                    {row.adjustment ? (
                                        <YoText
                                            variant="footnote"
                                            tone="secondary"
                                        >
                                            {row.adjustment}
                                        </YoText>
                                    ) : null}
                                </View>
                                <YoText variant="body" rounded numeric>
                                    {row.dose}
                                </YoText>
                            </View>
                        ))}
                    </Card>
                </View>
            ) : null}
        </Screen>
    )
}

const styles = StyleSheet.create({
    row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    flex: { flex: 1 },
})
