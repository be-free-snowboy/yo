import {
    BODY_AREAS,
    EQUIPMENT,
    Result,
    WEEKDAYS,
    type BodyArea,
    type Equipment,
    type Weekday,
} from '@yo/domain'
import {
    InsetGroupedList,
    ListRow,
    SegmentedControl,
    YoText,
    useTheme,
} from '@yo/ui'
import { useRouter } from 'expo-router'
import { View } from 'react-native'
import { ChoiceChips } from '../../components/ChoiceChips'
import { ErrorNotice } from '../../components/ErrorNotice'
import { LoadingState } from '../../components/LoadingState'
import { Screen } from '../../components/Screen'
import { useDevice, useYo } from '../../composition/YoProvider'
import { ko } from '../../copy/ko'
import { useAction } from '../../hooks/useAction'
import { useFocusReload } from '../../hooks/useFocusReload'
import { useQuery } from '../../hooks/useQuery'
import { Routes } from '../../navigation/routes'
import { ConfirmedWorkoutSchedule } from './ConfirmedWorkoutSchedule'

const WEEK_STARTS: readonly Weekday[] = ['mon', 'sun']

/** The list with `value` added or removed. */
function toggle<T>(list: readonly T[], value: T): T[] {
    return list.includes(value)
        ? list.filter((v) => v !== value)
        : [...list, value]
}

/**
 * 설정 (spec "화면과 사용자 흐름"): 음성, AI 연결, 백업 내보내기/가져오기, 저장 공간 상태 — plus
 * the week start and the action-plan reminders.
 */
export function SettingsScreen() {
    const app = useYo()
    const device = useDevice()
    const router = useRouter()
    const theme = useTheme()
    const action = useAction()
    const query = useQuery(async () => {
        const preferences = await app.preferences.execute()
        if (!preferences.ok) return Result.err(preferences.error)
        // The AI row is informative: a failure to read it shows "연결 안 됨".
        const [ai, schedule] = await Promise.all([
            app.aiConnection.execute(),
            app.workoutSchedule.execute(),
        ])
        return Result.ok({
            preferences: preferences.value,
            ai: ai.ok ? ai.value : { connected: false },
            schedule: schedule.ok ? schedule.value : undefined,
        })
    }, [app])
    useFocusReload(query.reload)
    if (query.status === 'loading') return <LoadingState />
    if (query.status === 'failed')
        return (
            <Screen>
                <ErrorNotice error={query.error} onRetry={query.reload} />
            </Screen>
        )
    const { preferences, ai, schedule } = query.value
    const confirmed = [schedule?.current, schedule?.upcoming].filter(
        (plan) => plan !== undefined
    )
    const update = (change: {
        voiceEnabled?: boolean
        weekStartsOn?: Weekday
        availableDays?: readonly Weekday[]
        equipment?: readonly Equipment[]
        soreAreas?: readonly BodyArea[]
    }) =>
        void action
            .run(() => app.updatePreferences.execute(change))
            .then(query.reload)
    const free = device.availableStorageBytes()

    return (
        <Screen testID="settings.screen">
            <InsetGroupedList header={ko.settings.workout}>
                <ListRow
                    title={ko.settings.voice}
                    subtitle={ko.settings.voiceHint}
                    switchValue={preferences.voiceEnabled}
                    onSwitchChange={(voiceEnabled) => update({ voiceEnabled })}
                    testID="settings.voice"
                />
                <ListRow
                    title={ko.settings.weekStart}
                    trailing={
                        <SegmentedControl<Weekday>
                            accessibilityLabel={ko.settings.weekStart}
                            segments={WEEK_STARTS.map((day) => ({
                                value: day,
                                label: ko.weekdays[day],
                            }))}
                            value={preferences.weekStartsOn}
                            onChange={(weekStartsOn) =>
                                update({ weekStartsOn })
                            }
                            style={{ width: 120 }}
                        />
                    }
                />
            </InsetGroupedList>
            <InsetGroupedList
                header={ko.settings.conditions}
                footer={ko.settings.conditionsHint}
            >
                <View
                    style={{ padding: theme.spacing.lg, gap: theme.spacing.md }}
                >
                    <View style={{ gap: theme.spacing.xs }}>
                        <YoText variant="subheadline">
                            {ko.settings.days}
                        </YoText>
                        <YoText variant="footnote" tone="secondary">
                            {ko.settings.daysHint}
                        </YoText>
                    </View>
                    <ChoiceChips
                        mode="multiple"
                        accessibilityLabel={ko.settings.days}
                        choices={WEEKDAYS.map((day) => ({
                            value: day,
                            label: ko.weekdays[day],
                            detail: ko.weekdaysLong[day],
                        }))}
                        selected={preferences.availableDays}
                        onToggle={(day) =>
                            update({
                                availableDays: toggle(
                                    preferences.availableDays,
                                    day
                                ),
                            })
                        }
                        testID="settings.days"
                    />
                    <ConfirmedWorkoutSchedule
                        plans={confirmed}
                        onChanged={query.reload}
                    />
                    <YoText variant="subheadline">
                        {ko.settings.equipment}
                    </YoText>
                    <ChoiceChips
                        mode="multiple"
                        accessibilityLabel={ko.settings.equipment}
                        choices={EQUIPMENT.map((item) => ({
                            value: item,
                            label: ko.onboarding.equipment[item],
                        }))}
                        selected={preferences.equipment}
                        onToggle={(item) =>
                            update({
                                equipment: toggle(preferences.equipment, item),
                            })
                        }
                    />
                    <YoText variant="subheadline">
                        {ko.settings.soreAreas}
                    </YoText>
                    <ChoiceChips
                        mode="multiple"
                        accessibilityLabel={ko.settings.soreAreas}
                        choices={BODY_AREAS.map((area) => ({
                            value: area,
                            label: ko.onboarding.sore[area],
                        }))}
                        selected={preferences.soreAreas}
                        onToggle={(area) =>
                            update({
                                soreAreas: toggle(preferences.soreAreas, area),
                            })
                        }
                    />
                </View>
            </InsetGroupedList>
            <InsetGroupedList header={ko.settings.planning}>
                <ListRow
                    title={ko.settings.actionPlans}
                    subtitle={ko.settings.actionPlansHint}
                    onPress={() => router.push(Routes.actionPlans)}
                    testID="settings.actionPlans"
                />
                <ListRow
                    title={ko.settings.ai}
                    value={
                        ai.connected && ai.provider
                            ? ko.settings.aiConnected(
                                  ko.ai.providers[ai.provider]
                              )
                            : ko.settings.aiOff
                    }
                    onPress={() => router.push(Routes.ai)}
                    testID="settings.ai"
                />
            </InsetGroupedList>
            <InsetGroupedList header={ko.settings.data}>
                <ListRow
                    title={ko.settings.backup}
                    onPress={() => router.push(Routes.backup)}
                    testID="settings.backup"
                />
                <ListRow
                    title={ko.settings.storage}
                    value={
                        free === undefined
                            ? ko.settings.storageUnknown
                            : ko.settings.storageFree((free / 1e9).toFixed(1))
                    }
                />
            </InsetGroupedList>
            <InsetGroupedList header={ko.settings.about}>
                <View
                    style={{ padding: theme.spacing.lg, gap: theme.spacing.sm }}
                >
                    <YoText variant="footnote" tone="secondary">
                        {ko.settings.privacy}
                    </YoText>
                    <YoText variant="footnote" tone="secondary">
                        {ko.common.notMedicalAdvice}
                    </YoText>
                </View>
            </InsetGroupedList>
        </Screen>
    )
}
