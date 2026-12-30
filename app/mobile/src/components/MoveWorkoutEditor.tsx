import type { LocalDate, PlanId } from '@yo/domain'
import { Button, YoText, useTheme } from '@yo/ui'
import { useState } from 'react'
import { View } from 'react-native'
import { useYo } from '../composition/YoProvider'
import { ko } from '../copy/ko'
import { useAction } from '../hooks/useAction'
import { useQuery } from '../hooks/useQuery'
import { formatDate, formatShortDate } from '../presentation/format'
import { ChoiceChips } from './ChoiceChips'
import { ErrorNotice } from './ErrorNotice'
import { LoadingState } from './LoadingState'

const choicesFor = (dates: readonly LocalDate[]) =>
    dates.map((date) => ({
        value: date.toString(),
        label: formatShortDate(date),
        detail: ko.weekdaysLong[date.weekday()],
    }))

export function MoveWorkoutEditor({
    planId,
    testID,
    onClose,
    onSaved,
}: {
    readonly planId: PlanId
    readonly testID: string
    readonly onClose: () => void
    readonly onSaved: () => void
}) {
    const app = useYo()
    const theme = useTheme()
    const action = useAction()
    const query = useQuery(
        () => app.workoutMoveOptions.execute(planId),
        [app, planId]
    )
    const [source, setSource] = useState<string>()
    const [destination, setDestination] = useState<string>()

    const cancel = (
        <Button
            title={ko.common.cancel}
            variant="plain"
            disabled={action.pending}
            onPress={onClose}
        />
    )
    if (query.status === 'loading')
        return (
            <View>
                <LoadingState />
                {cancel}
            </View>
        )
    if (query.status === 'failed')
        return (
            <View>
                <ErrorNotice error={query.error} onRetry={query.reload} />
                {cancel}
            </View>
        )

    const { fromDates, toDates } = query.value
    if (fromDates.length === 0 || toDates.length === 0)
        return (
            <View>
                <YoText variant="footnote" tone="secondary">
                    {fromDates.length === 0
                        ? ko.settings.noMovableWorkout
                        : ko.settings.noMoveTarget}
                </YoText>
                {cancel}
            </View>
        )

    const from =
        fromDates.find((date) => date.toString() === source) ??
        (fromDates.length === 1 ? fromDates[0] : undefined)
    const to = toDates.find((date) => date.toString() === destination)
    const save = () => {
        if (!from || !to) return
        void action
            .run(
                () =>
                    app.workout.moveWorkoutDate({
                        planId,
                        from,
                        to,
                    }),
                {
                    successMessage: ko.settings.workoutMoved(formatDate(to)),
                }
            )
            .then((done) => {
                if (done?.ok) onSaved()
                else if (done) query.reload()
            })
    }

    return (
        <View style={{ gap: theme.spacing.sm }} testID={testID}>
            <YoText variant="footnote" weight="600">
                {ko.settings.moveFrom}
            </YoText>
            <ChoiceChips
                mode="single"
                accessibilityLabel={ko.settings.moveFrom}
                choices={choicesFor(fromDates)}
                selected={from ? [from.toString()] : []}
                onToggle={setSource}
            />
            <YoText variant="footnote" weight="600">
                {ko.settings.moveTo}
            </YoText>
            <ChoiceChips
                mode="single"
                accessibilityLabel={ko.settings.moveTo}
                choices={choicesFor(toDates)}
                selected={to ? [to.toString()] : []}
                onToggle={setDestination}
            />
            <View
                style={{
                    flexDirection: 'row',
                    flexWrap: 'wrap',
                    gap: theme.spacing.xs,
                }}
            >
                <Button
                    title={ko.settings.moveSave}
                    onPress={save}
                    disabled={!from || !to}
                    loading={action.pending}
                />
                {cancel}
            </View>
        </View>
    )
}
