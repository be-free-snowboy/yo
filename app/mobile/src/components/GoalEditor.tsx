import type { Target } from '@yo/domain'
import { Button, Stepper, YoText, useTheme } from '@yo/ui'
import { useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { ko } from '../copy/ko'
import { defined } from '../presentation/defined'
import { formatSeconds } from '../presentation/format'

export interface GoalValues {
    readonly sets: number
    readonly target: Target
    readonly restSec?: number
}

export interface GoalEditorProps {
    readonly initial: GoalValues
    readonly onSave: (values: GoalValues) => void
    readonly saving?: boolean
    readonly saveLabel?: string
    readonly testID?: string
}

/**
 * Sets × (reps or seconds) and rest, edited with steppers. Seconds and rest move in
 * 5-second steps (every such value has a pre-rendered voice clip); the kind of target
 * never changes here — reps need a motion template (invariant 3), which enrollment adds.
 */
export function GoalEditor({
    initial,
    onSave,
    saving = false,
    saveLabel,
    testID,
}: GoalEditorProps) {
    const theme = useTheme()
    const [sets, setSets] = useState(initial.sets)
    const [amount, setAmount] = useState(
        initial.target.type === 'reps'
            ? initial.target.reps
            : initial.target.seconds
    )
    const [rest, setRest] = useState(initial.restSec)
    const reps = initial.target.type === 'reps'
    const row = (label: string, control: React.ReactNode) => (
        <View style={[styles.row, { minHeight: theme.touch.minTarget }]}>
            <YoText variant="body">{label}</YoText>
            {control}
        </View>
    )
    return (
        <View style={{ gap: theme.spacing.md }} {...defined({ testID })}>
            {row(
                ko.exercises.sets,
                <Stepper
                    accessibilityLabel={ko.exercises.sets}
                    value={sets}
                    min={1}
                    max={10}
                    onChange={setSets}
                />
            )}
            {row(
                reps ? ko.exercises.reps : ko.exercises.seconds,
                <Stepper
                    accessibilityLabel={
                        reps ? ko.exercises.reps : ko.exercises.seconds
                    }
                    value={amount}
                    min={reps ? 1 : 5}
                    max={reps ? 99 : 600}
                    step={reps ? 1 : 5}
                    format={reps ? (n) => `${n}회` : formatSeconds}
                    onChange={setAmount}
                />
            )}
            {rest !== undefined
                ? row(
                      ko.exercises.rest,
                      <Stepper
                          accessibilityLabel={ko.exercises.rest}
                          value={rest}
                          min={0}
                          max={300}
                          step={15}
                          format={formatSeconds}
                          onChange={setRest}
                      />
                  )
                : null}
            <Button
                title={saveLabel ?? ko.exercises.saveGoal}
                loading={saving}
                onPress={() =>
                    onSave({
                        sets,
                        target: reps
                            ? { type: 'reps', reps: amount }
                            : { type: 'time', seconds: amount },
                        ...(rest !== undefined ? { restSec: rest } : {}),
                    })
                }
                {...defined({ testID: testID ? `${testID}.save` : undefined })}
            />
        </View>
    )
}

const styles = StyleSheet.create({
    row: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
    },
})
