import { MUSCLE_GROUPS, type Modality, type MuscleGroup } from '@yo/domain'
import { Card, SegmentedControl, YoText, useTheme } from '@yo/ui'
import { useRouter } from 'expo-router'
import { useState } from 'react'
import { View } from 'react-native'
import { ChoiceChips } from '../../components/ChoiceChips'
import { ErrorNotice } from '../../components/ErrorNotice'
import { GoalEditor, type GoalValues } from '../../components/GoalEditor'
import { Screen } from '../../components/Screen'
import { TextField } from '../../components/TextField'
import { useYo } from '../../composition/YoProvider'
import { ko } from '../../copy/ko'
import { useAction } from '../../hooks/useAction'
import { Routes } from '../../navigation/routes'

const MODALITIES: readonly Modality[] = [
    'strength',
    'aerobic',
    'isometric',
    'mobility',
]

/**
 * 운동 등록 (spec flow 2): + → name and icon → kind. A new exercise starts on the timer
 * with a timed goal; its motion can be recorded afterwards, which unlocks rep goals
 * (invariant 3).
 */
export function NewExerciseScreen() {
    const app = useYo()
    const router = useRouter()
    const theme = useTheme()
    const action = useAction()
    const [name, setName] = useState('')
    const [modality, setModality] = useState<Modality>('strength')
    const [muscles, setMuscles] = useState<readonly MuscleGroup[]>([])

    const create = (goal: GoalValues) =>
        void action
            .run(() =>
                app.createExercise.execute({
                    name: name.trim(),
                    icon: 'figure.strengthtraining.functional',
                    modality,
                    muscles: muscles.map((group) => ({ group, weight: 1 })),
                    goal: {
                        sets: goal.sets,
                        seconds:
                            goal.target.type === 'time'
                                ? goal.target.seconds
                                : 30,
                        restSec: goal.restSec ?? 30,
                    },
                })
            )
            .then((done) => {
                if (done?.ok)
                    router.replace(Routes.exercise(done.value.exercise.id))
            })

    return (
        <Screen testID="newExercise.screen">
            <YoText variant="title1" rounded accessibilityRole="header">
                {ko.newExercise.title}
            </YoText>
            {action.error ? <ErrorNotice error={action.error} /> : null}
            <TextField
                label={ko.newExercise.name}
                value={name}
                onChangeText={setName}
                placeholder={ko.newExercise.namePlaceholder}
                maxLength={40}
                testID="newExercise.name"
            />
            <View style={{ gap: theme.spacing.sm }}>
                <YoText variant="headline">{ko.newExercise.modality}</YoText>
                <SegmentedControl<Modality>
                    accessibilityLabel={ko.newExercise.modality}
                    segments={MODALITIES.map((m) => ({
                        value: m,
                        label: ko.newExercise.modalities[m],
                    }))}
                    value={modality}
                    onChange={setModality}
                />
            </View>
            <View style={{ gap: theme.spacing.sm }}>
                <YoText variant="headline">{ko.newExercise.muscles}</YoText>
                <ChoiceChips<MuscleGroup>
                    mode="multiple"
                    accessibilityLabel={ko.newExercise.muscles}
                    choices={MUSCLE_GROUPS.map((g) => ({
                        value: g,
                        label: ko.muscles[g],
                    }))}
                    selected={muscles}
                    onToggle={(g) =>
                        setMuscles(
                            muscles.includes(g)
                                ? muscles.filter((m) => m !== g)
                                : [...muscles, g]
                        )
                    }
                />
            </View>
            <Card title={ko.newExercise.goal}>
                <GoalEditor
                    initial={{
                        sets: 2,
                        target: { type: 'time', seconds: 30 },
                        restSec: 30,
                    }}
                    saveLabel={ko.newExercise.create}
                    saving={action.pending}
                    onSave={create}
                    testID="newExercise.goal"
                />
            </Card>
            <YoText variant="footnote" tone="secondary">
                {ko.newExercise.nextWeek}
            </YoText>
            <YoText variant="footnote" tone="tertiary">
                {ko.newExercise.motionLater}
            </YoText>
        </Screen>
    )
}
