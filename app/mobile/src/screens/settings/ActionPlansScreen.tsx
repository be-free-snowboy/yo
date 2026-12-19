import { WEEKDAYS, type ActionPlan, type Weekday } from '@yo/domain'
import {
    Button,
    Card,
    InsetGroupedList,
    ListRow,
    Stepper,
    YoText,
    useTheme,
} from '@yo/ui'
import { useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { ChoiceChips } from '../../components/ChoiceChips'
import { ErrorNotice } from '../../components/ErrorNotice'
import { LoadingState } from '../../components/LoadingState'
import { Screen } from '../../components/Screen'
import { TextField } from '../../components/TextField'
import { useYo } from '../../composition/YoProvider'
import { ko } from '../../copy/ko'
import { useAction } from '../../hooks/useAction'
import { useQuery } from '../../hooks/useQuery'

const pad = (n: number) => String(n).padStart(2, '0')

/**
 * 실행 계획 (spec, P1): weekday + time + place ("평일 저녁 식사 후, 거실에서"); the coach
 * reminds at that moment, so starting never depends on memory.
 */
export function ActionPlansScreen() {
    const app = useYo()
    const theme = useTheme()
    const action = useAction()
    const query = useQuery(() => app.actionPlans.execute(), [app])
    const [weekday, setWeekday] = useState<Weekday>('mon')
    const [hour, setHour] = useState(19)
    const [minute, setMinute] = useState(30)
    const [place, setPlace] = useState('')

    if (query.status === 'loading') return <LoadingState />
    if (query.status === 'failed')
        return (
            <Screen>
                <ErrorNotice error={query.error} onRetry={query.reload} />
            </Screen>
        )

    const add = () =>
        void action
            .run(() =>
                app.createActionPlan.execute({
                    weekday,
                    time: `${pad(hour)}:${pad(minute)}`,
                    place,
                })
            )
            .then((done) => {
                if (done?.ok) {
                    setPlace('')
                    query.reload()
                }
            })
    const toggle = (plan: ActionPlan, enabled: boolean) =>
        void action
            .run(() =>
                app.updateActionPlan.execute({
                    id: plan.id,
                    weekday: plan.weekday,
                    time: plan.time.toString(),
                    place: plan.place,
                    enabled,
                })
            )
            .then(query.reload)
    const remove = (plan: ActionPlan) =>
        void action
            .run(() => app.deleteActionPlan.execute({ id: plan.id }))
            .then(query.reload)

    return (
        <Screen testID="actionPlans.screen">
            <YoText variant="body" tone="secondary">
                {ko.actionPlans.subtitle}
            </YoText>
            {action.error ? <ErrorNotice error={action.error} /> : null}
            {query.value.length === 0 ? (
                <YoText variant="subheadline" tone="tertiary">
                    {ko.actionPlans.empty}
                </YoText>
            ) : (
                <InsetGroupedList>
                    {query.value.map((plan) => (
                        <View key={plan.id}>
                            <ListRow
                                title={`${ko.weekdaysLong[plan.weekday]} ${plan.time.toString()}`}
                                subtitle={plan.place}
                                switchValue={plan.enabled}
                                onSwitchChange={(on) => toggle(plan, on)}
                            />
                            <ListRow
                                title={ko.actionPlans.delete}
                                destructive
                                onPress={() => remove(plan)}
                            />
                        </View>
                    ))}
                </InsetGroupedList>
            )}
            <Card title={ko.actionPlans.add}>
                <View style={{ gap: theme.spacing.lg }}>
                    <ChoiceChips<Weekday>
                        mode="single"
                        accessibilityLabel={ko.actionPlans.weekday}
                        choices={WEEKDAYS.map((day) => ({
                            value: day,
                            label: ko.weekdays[day],
                            detail: ko.weekdaysLong[day],
                        }))}
                        selected={[weekday]}
                        onToggle={setWeekday}
                    />
                    <View style={styles.row}>
                        <YoText variant="body">{ko.actionPlans.time}</YoText>
                        <View style={[styles.row, { gap: theme.spacing.sm }]}>
                            <Stepper
                                accessibilityLabel={ko.actionPlans.hour}
                                value={hour}
                                min={0}
                                max={23}
                                format={(n) => `${pad(n)}시`}
                                onChange={setHour}
                            />
                            <Stepper
                                accessibilityLabel={ko.actionPlans.minute}
                                value={minute}
                                min={0}
                                max={55}
                                step={5}
                                format={(n) => `${pad(n)}분`}
                                onChange={setMinute}
                            />
                        </View>
                    </View>
                    <TextField
                        label={ko.actionPlans.place}
                        value={place}
                        onChangeText={setPlace}
                        placeholder={ko.actionPlans.placePlaceholder}
                        maxLength={40}
                        testID="actionPlans.place"
                    />
                    <Button
                        title={ko.actionPlans.save}
                        loading={action.pending}
                        disabled={place.trim().length === 0}
                        onPress={add}
                        testID="actionPlans.add"
                    />
                </View>
            </Card>
        </Screen>
    )
}

const styles = StyleSheet.create({
    row: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
    },
})
