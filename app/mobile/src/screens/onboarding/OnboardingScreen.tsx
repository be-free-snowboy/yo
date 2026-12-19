import { BODY_AREAS, EQUIPMENT, WEEKDAYS } from '@yo/domain'
import { Button, StatusBanner, YoText, useTheme } from '@yo/ui'
import { useRouter } from 'expo-router'
import { useState } from 'react'
import { View } from 'react-native'
import { ChoiceChips } from '../../components/ChoiceChips'
import { ErrorNotice } from '../../components/ErrorNotice'
import { Screen } from '../../components/Screen'
import { useDevice, useYo } from '../../composition/YoProvider'
import { ko } from '../../copy/ko'
import { useAction } from '../../hooks/useAction'
import { Routes } from '../../navigation/routes'
import {
    OnboardingDraft,
    type OnboardingStep,
} from '../../presentation/onboarding-draft'

type Goal = 'rehab' | 'fitness' | 'strength'
const GOALS: readonly Goal[] = ['rehab', 'fitness', 'strength']

/**
 * 처음 시작 (spec flow 1): goal, available days, equipment and sore areas → the first
 * week's plan, active from today. Rehabilitation requires the "not medical advice"
 * notice (P3). One question per page, so each tap is a single decision.
 */
export function OnboardingScreen() {
    const app = useYo()
    const device = useDevice()
    const router = useRouter()
    const theme = useTheme()
    const action = useAction()
    const [draft, setDraft] = useState(() => OnboardingDraft.start())
    const step = draft.step

    const finish = () =>
        void action
            .run(() => app.onboarding.execute(draft.answers(device.timeZone())))
            .then((done) => {
                if (done?.ok) router.replace(Routes.today)
            })

    const footer = (
        <>
            {step === 'notice' ? (
                <Button
                    title={ko.onboarding.create}
                    size="large"
                    fullWidth
                    haptic="medium"
                    loading={action.pending}
                    disabled={!draft.canAdvance}
                    onPress={finish}
                    testID="onboarding.create"
                />
            ) : (
                <Button
                    title={
                        step === 'welcome'
                            ? ko.onboarding.begin
                            : ko.common.next
                    }
                    size="large"
                    fullWidth
                    disabled={!draft.canAdvance}
                    onPress={() => setDraft(draft.next())}
                    testID="onboarding.next"
                />
            )}
            {step !== 'welcome' ? (
                <Button
                    title={ko.common.back}
                    variant="plain"
                    fullWidth
                    onPress={() => setDraft(draft.previous())}
                />
            ) : null}
        </>
    )

    return (
        <Screen footer={footer} testID={`onboarding.${step}`}>
            <StepContent step={step} draft={draft} onChange={setDraft} />
            {action.error ? <ErrorNotice error={action.error} /> : null}
            <View style={{ height: theme.spacing.sm }} />
        </Screen>
    )
}

function StepContent({
    step,
    draft,
    onChange,
}: {
    readonly step: OnboardingStep
    readonly draft: OnboardingDraft
    readonly onChange: (next: OnboardingDraft) => void
}) {
    const theme = useTheme()
    switch (step) {
        case 'welcome':
            return (
                <View
                    style={{
                        gap: theme.spacing.lg,
                        paddingTop: theme.spacing.xxxl,
                    }}
                >
                    <YoText
                        variant="largeTitle"
                        rounded
                        accessibilityRole="header"
                    >
                        {ko.onboarding.welcome}
                    </YoText>
                    <YoText variant="body" tone="secondary">
                        {ko.onboarding.welcomeBody}
                    </YoText>
                </View>
            )
        case 'goal':
            return (
                <Question title={ko.onboarding.goalTitle}>
                    <ChoiceChips<Goal>
                        mode="single"
                        layout="rows"
                        accessibilityLabel={ko.onboarding.goalTitle}
                        choices={GOALS.map((goal) => ({
                            value: goal,
                            label: ko.onboarding.goals[goal].title,
                            detail: ko.onboarding.goals[goal].detail,
                        }))}
                        selected={draft.goal ? [draft.goal] : []}
                        onToggle={(goal) => onChange(draft.withGoal(goal))}
                    />
                </Question>
            )
        case 'days':
            return (
                <Question
                    title={ko.onboarding.daysTitle}
                    hint={ko.onboarding.daysHint}
                >
                    <ChoiceChips
                        mode="multiple"
                        accessibilityLabel={ko.onboarding.daysTitle}
                        choices={WEEKDAYS.map((day) => ({
                            value: day,
                            label: ko.weekdays[day],
                            detail: ko.weekdaysLong[day],
                        }))}
                        selected={draft.days}
                        onToggle={(day) => onChange(draft.toggleDay(day))}
                    />
                </Question>
            )
        case 'equipment':
            return (
                <Question
                    title={ko.onboarding.equipmentTitle}
                    hint={ko.onboarding.equipmentHint}
                >
                    <ChoiceChips
                        mode="multiple"
                        accessibilityLabel={ko.onboarding.equipmentTitle}
                        choices={EQUIPMENT.map((item) => ({
                            value: item,
                            label: ko.onboarding.equipment[item],
                        }))}
                        selected={draft.equipment}
                        onToggle={(item) =>
                            onChange(draft.toggleEquipment(item))
                        }
                    />
                </Question>
            )
        case 'sore':
            return (
                <Question
                    title={ko.onboarding.soreTitle}
                    hint={ko.onboarding.soreHint}
                >
                    <ChoiceChips
                        mode="multiple"
                        accessibilityLabel={ko.onboarding.soreTitle}
                        choices={BODY_AREAS.map((area) => ({
                            value: area,
                            label: ko.onboarding.sore[area],
                        }))}
                        selected={draft.soreAreas}
                        onToggle={(area) => onChange(draft.toggleSore(area))}
                    />
                </Question>
            )
        case 'notice':
            return (
                <Question title={ko.onboarding.noticeTitle}>
                    <StatusBanner
                        tone="warning"
                        message={ko.onboarding.notice}
                    />
                    <ChoiceChips<'accepted'>
                        mode="multiple"
                        accessibilityLabel={ko.onboarding.noticeTitle}
                        choices={[
                            {
                                value: 'accepted',
                                label: ko.onboarding.noticeAccept,
                            },
                        ]}
                        selected={draft.noticeAccepted ? ['accepted'] : []}
                        onToggle={() => onChange(draft.toggleNotice())}
                    />
                </Question>
            )
    }
}

function Question({
    title,
    hint,
    children,
}: {
    readonly title: string
    readonly hint?: string
    readonly children: React.ReactNode
}) {
    const theme = useTheme()
    return (
        <View style={{ gap: theme.spacing.lg, paddingTop: theme.spacing.xl }}>
            <View style={{ gap: theme.spacing.xs }}>
                <YoText variant="title1" rounded accessibilityRole="header">
                    {title}
                </YoText>
                {hint ? (
                    <YoText variant="subheadline" tone="secondary">
                        {hint}
                    </YoText>
                ) : null}
            </View>
            {children}
        </View>
    )
}
