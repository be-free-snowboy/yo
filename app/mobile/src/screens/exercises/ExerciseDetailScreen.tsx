import {
    AppErrors,
    type ExerciseProgress,
    type ExerciseSummary,
} from '@yo/application'
import { Result } from '@yo/domain'
import {
    Button,
    Card,
    PillBadge,
    StatTile,
    TrendChart,
    YoText,
    useTheme,
} from '@yo/ui'
import { Stack, useLocalSearchParams, useRouter } from 'expo-router'
import { Alert, View } from 'react-native'
import { ErrorNotice } from '../../components/ErrorNotice'
import { GoalEditor } from '../../components/GoalEditor'
import { LoadingState } from '../../components/LoadingState'
import { Screen } from '../../components/Screen'
import { useYo } from '../../composition/YoProvider'
import { ko } from '../../copy/ko'
import { useAction } from '../../hooks/useAction'
import { useQuery } from '../../hooks/useQuery'
import { Routes } from '../../navigation/routes'
import { toExerciseTile } from '../../presentation/exercise-model'
import { formatDose } from '../../presentation/format'
import { ExerciseWeekdayEditor } from './ExerciseWeekdayEditor'

/**
 * One exercise: its current goal (edit = a new goal version, never an overwrite,
 * invariant 4), its weekly trend with goal-change markers, records, motion enrollment
 * and 보관 (its history stays for reports).
 */
export function ExerciseDetailScreen() {
    const app = useYo()
    const { exerciseId } = useLocalSearchParams<{
        exerciseId: string
    }>()
    const query = useQuery(async () => {
        const list = await app.exercises.execute()
        if (!list.ok) return Result.err(list.error)
        const summary = list.value.find((s) => s.exercise.id === exerciseId)
        if (!summary)
            return Result.err(AppErrors.notFound('exercise', exerciseId))
        const progress = await app.exerciseProgress.execute({ weeks: 6 })
        return Result.ok({
            summary,
            progress: progress.ok
                ? progress.value.find((p) => p.exercise.id === exerciseId)
                : undefined,
        })
    }, [app, exerciseId])
    if (query.status === 'loading') return <LoadingState />
    if (query.status === 'failed')
        return (
            <Screen>
                <ErrorNotice error={query.error} onRetry={query.reload} />
            </Screen>
        )
    return <Detail {...query.value} reload={query.reload} />
}

function Detail({
    summary,
    progress,
    reload,
}: {
    readonly summary: ExerciseSummary
    readonly progress: ExerciseProgress | undefined
    readonly reload: () => void
}) {
    const app = useYo()
    const router = useRouter()
    const theme = useTheme()
    const action = useAction()
    const tile = toExerciseTile(summary)
    const goal = summary.goal
    const schedule = summary.schedule
    const weeks = progress?.trend.weeks ?? []
    const line = progress?.trend.line

    const saveGoal = (values: {
        sets: number
        target: NonNullable<typeof goal>['target']
        restSec?: number
    }) =>
        void action
            .run(
                () =>
                    app.editGoal.execute({
                        exerciseId: summary.exercise.id,
                        sets: values.sets,
                        target: values.target,
                        ...(values.restSec !== undefined
                            ? { restSec: values.restSec }
                            : {}),
                    }),
                { successMessage: ko.exercises.goalSaved }
            )
            .then((done) => {
                if (done?.ok) reload()
            })
    const archive = () =>
        Alert.alert(ko.exercises.archive, ko.exercises.archiveHint, [
            { text: ko.common.cancel, style: 'cancel' },
            {
                text: ko.exercises.archive,
                style: 'destructive',
                onPress: () =>
                    void action
                        .run(() =>
                            app.archiveExercise.execute({
                                exerciseId: summary.exercise.id,
                            })
                        )
                        .then((done) => {
                            if (done?.ok) router.back()
                        }),
            },
        ])

    return (
        <Screen testID="exercise.detail">
            <Stack.Screen options={{ title: summary.exercise.name }} />
            <View style={{ gap: theme.spacing.xs }}>
                <YoText variant="title1" rounded accessibilityRole="header">
                    {summary.exercise.name}
                </YoText>
                <PillBadge label={tile.status.label} tone={tile.status.tone} />
            </View>
            {schedule ? (
                <ExerciseWeekdayEditor
                    key={schedule.planId}
                    exerciseId={summary.exercise.id}
                    title={ko.exercises.schedule}
                    schedule={schedule}
                    onChanged={reload}
                />
            ) : null}
            {goal ? (
                <Card
                    title={`${ko.exercises.goal} · ${formatDose(goal.sets, goal.target)}`}
                >
                    {goal.reason ? (
                        <YoText
                            variant="subheadline"
                            tone="secondary"
                            style={{ marginBottom: theme.spacing.md }}
                        >
                            {goal.reason}
                        </YoText>
                    ) : null}
                    <GoalEditor
                        key={goal.id}
                        initial={{
                            sets: goal.sets,
                            target: goal.target,
                            restSec: goal.restSec,
                        }}
                        saving={action.pending}
                        onSave={saveGoal}
                        testID="exercise.goal"
                    />
                </Card>
            ) : null}
            {weeks.length > 0 ? (
                <Card title={ko.report.trends}>
                    <TrendChart
                        values={weeks.map((w) => w.volume)}
                        {...(line
                            ? {
                                  trend: {
                                      slope: line.slope,
                                      intercept: line.intercept,
                                  },
                              }
                            : {})}
                        goalChanges={weeks.flatMap((w, i) =>
                            w.goalChanged ? [i] : []
                        )}
                        accessibilityLabel={ko.report.trendLabel(
                            summary.exercise.name
                        )}
                        color={theme.colors.ring.achievement.solid}
                    />
                </Card>
            ) : null}
            {progress?.records ? (
                <View style={{ flexDirection: 'row', gap: theme.spacing.md }}>
                    {progress.records.mostReps ? (
                        <Card style={{ flex: 1 }}>
                            <StatTile
                                label={ko.report.mostReps}
                                value={progress.records.mostReps.value}
                                unit="회"
                            />
                        </Card>
                    ) : null}
                    {progress.records.longestHold ? (
                        <Card style={{ flex: 1 }}>
                            <StatTile
                                label={ko.report.longestHold}
                                value={progress.records.longestHold.value}
                                unit="초"
                            />
                        </Card>
                    ) : null}
                </View>
            ) : null}
            <Card title={ko.exercises.template}>
                <View style={{ gap: theme.spacing.md }}>
                    <YoText variant="subheadline" tone="secondary">
                        {ko.enrollment.privacy}
                    </YoText>
                    <Button
                        title={
                            summary.needsTrial
                                ? ko.exercises.trial
                                : summary.hasTemplate
                                  ? ko.exercises.reEnroll
                                  : ko.exercises.enroll
                        }
                        variant="tinted"
                        onPress={() =>
                            router.push(Routes.enrollment(summary.exercise.id))
                        }
                        testID="exercise.enroll"
                    />
                </View>
            </Card>
            <Button
                title={ko.exercises.archive}
                variant="plain"
                tint={theme.colors.system.red}
                onPress={archive}
                accessibilityHint={ko.exercises.archiveHint}
            />
        </Screen>
    )
}
