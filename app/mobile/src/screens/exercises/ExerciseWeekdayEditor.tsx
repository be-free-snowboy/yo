import type { ExerciseSchedule } from '@yo/application'
import { WEEKDAYS, type ExerciseId, type Weekday } from '@yo/domain'
import { Button, Card, IconButton, YoText, useTheme } from '@yo/ui'
import { useState } from 'react'
import { View } from 'react-native'
import { ChoiceChips } from '../../components/ChoiceChips'
import { useYo } from '../../composition/YoProvider'
import { ko } from '../../copy/ko'
import { useAction } from '../../hooks/useAction'

export function ExerciseWeekdayEditor({
    exerciseId,
    title,
    schedule,
    onChanged,
    onClose,
}: {
    readonly exerciseId: ExerciseId
    readonly title: string
    readonly schedule: ExerciseSchedule
    readonly onChanged: () => void
    readonly onClose?: () => void
}) {
    const app = useYo()
    const action = useAction()
    const todayAction = useAction()
    const theme = useTheme()
    const today = schedule.today
    const saved = schedule.dates.map((date) => date.weekday())
    const snapshot = `${schedule.planId}:${saved.join(',')}:${schedule.editableDays.join(',')}`
    const [draft, setDraft] = useState<{
        readonly snapshot: string
        readonly days: readonly Weekday[]
    }>()
    const selected = draft?.snapshot === snapshot ? draft.days : saved
    const changes = WEEKDAYS.flatMap((day) => {
        const on = selected.includes(day)
        return on === saved.includes(day) ? [] : [{ day, selected: on }]
    })

    const toggle = (day: Weekday) => {
        setDraft((previous) => {
            const days = previous?.snapshot === snapshot ? previous.days : saved
            return {
                snapshot,
                days: days.includes(day)
                    ? days.filter((entry) => entry !== day)
                    : [...days, day],
            }
        })
    }
    const save = () => {
        if (!changes.length) return
        void action
            .run(
                () =>
                    app.workout.setExerciseWeekdays({
                        planId: schedule.planId,
                        exerciseId,
                        changes,
                    }),
                { successMessage: ko.exercises.weekdaysSaved }
            )
            .then((done) => {
                if (
                    done &&
                    (done.ok || done.error.code === 'plan.weekdays_unavailable')
                )
                    onChanged()
            })
    }
    const toggleToday = () => {
        if (!today) return
        void todayAction
            .run(
                () =>
                    app.workout.setTodayExercise({
                        date: today.date,
                        exerciseId,
                        selected: !today.added,
                    }),
                {
                    successMessage: today.added
                        ? ko.exercises.removedToday
                        : ko.exercises.addedToday,
                }
            )
            .then((done) => {
                if (
                    done &&
                    (done.ok || done.error.code === 'plan.today_unavailable')
                )
                    onChanged()
            })
    }

    return (
        <Card
            padding={theme.spacing.md}
            style={{ width: '100%' }}
            testID="exercise.weekdayEditor"
        >
            <View
                style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: theme.spacing.xs,
                }}
            >
                <YoText
                    variant="headline"
                    accessibilityRole="header"
                    style={{ flex: 1 }}
                >
                    {title}
                </YoText>
                {onClose ? (
                    <IconButton
                        icon="close"
                        accessibilityLabel={ko.common.close}
                        onPress={onClose}
                        variant="gray"
                        size="small"
                    />
                ) : null}
            </View>
            {today ? (
                <Button
                    title={
                        today.added
                            ? ko.exercises.removeToday
                            : ko.exercises.addToday
                    }
                    icon={today.added ? 'minus' : 'plus'}
                    variant="gray"
                    onPress={toggleToday}
                    disabled={action.pending}
                    loading={todayAction.pending}
                    fullWidth
                />
            ) : null}
            <YoText variant="footnote" tone="secondary">
                {schedule.upcoming
                    ? ko.exercises.upcomingPlan
                    : ko.exercises.currentPlan}
            </YoText>
            <ChoiceChips
                mode="multiple"
                layout="weekdays"
                disabled={action.pending}
                accessibilityLabel={ko.exercises.schedule}
                choices={WEEKDAYS.map((day) => ({
                    value: day,
                    label: ko.weekdays[day],
                    accessibilityLabel: ko.weekdaysLong[day],
                    disabled: !schedule.editableDays.includes(day),
                }))}
                selected={selected}
                onToggle={toggle}
            />
            {schedule.editableDays.length > 0 &&
            !schedule.upcoming &&
            schedule.editableDays.length < WEEKDAYS.length ? (
                <YoText variant="footnote" tone="secondary">
                    {ko.exercises.weekdaysPast}
                </YoText>
            ) : null}
            {schedule.editableDays.length > 0 ? (
                <Button
                    title={ko.exercises.saveWeekdays}
                    onPress={save}
                    disabled={changes.length === 0 || todayAction.pending}
                    loading={action.pending}
                    fullWidth
                />
            ) : (
                <YoText variant="footnote" tone="secondary">
                    {ko.exercises.weekdaysLocked}
                </YoText>
            )}
        </Card>
    )
}
