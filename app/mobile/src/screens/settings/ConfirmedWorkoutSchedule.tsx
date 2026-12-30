import type { ScheduledPlan } from '@yo/application'
import type { PlanId } from '@yo/domain'
import { Button, YoText, useTheme } from '@yo/ui'
import { useState } from 'react'
import { View } from 'react-native'
import { MoveWorkoutEditor } from '../../components/MoveWorkoutEditor'
import { ko } from '../../copy/ko'
import {
    formatDate,
    formatShortDate,
    formatWeekdays,
} from '../../presentation/format'

export function ConfirmedWorkoutSchedule({
    plans,
    onChanged,
}: {
    readonly plans: readonly ScheduledPlan[]
    readonly onChanged: () => void
}) {
    const theme = useTheme()
    const [editing, setEditing] = useState<PlanId>()
    if (plans.length === 0) return null
    const activeEditor = plans.find(
        (plan) => plan.id === editing && plan.active
    )?.id

    return (
        <View
            style={{ gap: theme.spacing.sm }}
            testID="settings.confirmedSchedule"
        >
            <YoText variant="footnote" weight="600">
                {ko.settings.confirmedDays}
            </YoText>
            {plans.map(({ id, weekStart, days, active }) => (
                <View key={id} style={{ gap: theme.spacing.xs }}>
                    <YoText variant="subheadline">
                        {ko.settings.confirmedPlan(
                            formatShortDate(weekStart),
                            formatWeekdays(days) || ko.settings.noWorkoutDays
                        )}
                    </YoText>
                    {activeEditor === id ? (
                        <MoveWorkoutEditor
                            planId={id}
                            testID="settings.moveWorkout"
                            onClose={() => setEditing(undefined)}
                            onSaved={() => {
                                setEditing(undefined)
                                onChanged()
                            }}
                        />
                    ) : active &&
                      days.length > 0 &&
                      activeEditor === undefined ? (
                        <Button
                            title={ko.settings.moveWorkout}
                            variant="gray"
                            size="small"
                            accessibilityHint={formatDate(weekStart)}
                            onPress={() => setEditing(id)}
                        />
                    ) : null}
                </View>
            ))}
        </View>
    )
}
