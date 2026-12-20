import { Weekdays, type ExerciseId } from '@yo/domain'
import {
    Card,
    Icon,
    PillBadge,
    ScalePressable,
    YoText,
    useTheme,
    withAlpha,
} from '@yo/ui'
import { useRouter } from 'expo-router'
import { Fragment, useState } from 'react'
import { StyleSheet, View, useWindowDimensions } from 'react-native'
import { ErrorNotice } from '../../components/ErrorNotice'
import { LoadingState } from '../../components/LoadingState'
import { Screen } from '../../components/Screen'
import { useYo } from '../../composition/YoProvider'
import { ko } from '../../copy/ko'
import { useFocusReload } from '../../hooks/useFocusReload'
import { useQuery } from '../../hooks/useQuery'
import { Routes } from '../../navigation/routes'
import { toExerciseTile } from '../../presentation/exercise-model'
import { formatWeekdays } from '../../presentation/format'
import { ExerciseWeekdayEditor } from './ExerciseWeekdayEditor'

/**
 * 운동 (spec "운동 목록 / 편집"): an icon grid with each exercise's current goal and
 * whether a motion template counts it. Tapping opens its goal and enrollment.
 */
export function ExercisesScreen() {
    const app = useYo()
    const router = useRouter()
    const theme = useTheme()
    const scheduleTint = theme.colors.tone.info
    const { width, fontScale } = useWindowDimensions()
    const query = useQuery(() => app.exercises.execute(), [app])
    const [editingId, setEditingId] = useState<ExerciseId>()
    useFocusReload(query.reload)
    if (query.status === 'loading') return <LoadingState />
    if (query.status === 'failed')
        return (
            <Screen>
                <ErrorNotice error={query.error} onRetry={query.reload} />
            </Screen>
        )
    // Leave room for both controls in the card header.
    const columns = width < 340 || fontScale > 1.6 ? 1 : 2
    const tileWidth =
        (width - theme.spacing.lg * 2 - theme.spacing.md * (columns - 1)) /
        columns
    const editingIndex = query.value.findIndex(
        (entry) => entry.exercise.id === editingId
    )
    const editing = query.value[editingIndex]
    const editorAfter = Math.min(
        query.value.length - 1,
        (Math.floor(editingIndex / columns) + 1) * columns - 1
    )
    return (
        <Screen testID="exercises.screen" onRefresh={query.reload}>
            <View style={[styles.grid, { gap: theme.spacing.md }]}>
                {query.value.map((summary, index) => {
                    const tile = toExerciseTile(summary)
                    const schedule = summary.schedule
                    const days = Weekdays.normalize(
                        schedule?.dates.map((date) => date.weekday()) ?? []
                    )
                    const expanded = editingId === summary.exercise.id
                    const card = (
                        <Card style={{ width: tileWidth }}>
                            <View
                                style={[
                                    styles.tileHeader,
                                    { gap: theme.spacing.xs },
                                ]}
                            >
                                <View
                                    style={[
                                        styles.icon,
                                        {
                                            backgroundColor:
                                                theme.colors.elevated,
                                            borderRadius: theme.radii.md,
                                        },
                                    ]}
                                >
                                    <Icon
                                        name="figure"
                                        size={28}
                                        color={
                                            theme.colors.ring.achievement.solid
                                        }
                                    />
                                </View>
                                {schedule ? (
                                    <ScalePressable
                                        accessibilityRole="button"
                                        accessibilityLabel={`${tile.name} ${ko.exercises.schedule}, ${days.map((day) => ko.weekdaysLong[day]).join(', ') || ko.exercises.unassigned}`}
                                        accessibilityState={{ expanded }}
                                        onPress={() =>
                                            setEditingId(
                                                expanded
                                                    ? undefined
                                                    : summary.exercise.id
                                            )
                                        }
                                        haptic="light"
                                        testID={`exercise.schedule.${tile.id}`}
                                        style={[
                                            styles.scheduleBadge,
                                            {
                                                backgroundColor: withAlpha(
                                                    scheduleTint,
                                                    0.2
                                                ),
                                                borderRadius: theme.radii.pill,
                                                minHeight:
                                                    theme.touch.minTarget,
                                                paddingHorizontal:
                                                    theme.spacing.sm,
                                                paddingVertical:
                                                    theme.spacing.xs,
                                            },
                                        ]}
                                    >
                                        <YoText
                                            variant="caption"
                                            color={scheduleTint}
                                            weight="700"
                                            align="center"
                                            style={styles.scheduleLabel}
                                        >
                                            {formatWeekdays(days) ||
                                                ko.exercises.unassigned}
                                        </YoText>
                                    </ScalePressable>
                                ) : (
                                    <PillBadge
                                        label={ko.exercises.unassigned}
                                    />
                                )}
                            </View>
                            <ScalePressable
                                accessibilityRole="button"
                                accessibilityLabel={`${tile.name}, ${tile.goal}, ${tile.status.label}`}
                                onPress={() =>
                                    router.push(Routes.exercise(tile.id))
                                }
                                testID={`exercise.${tile.id}`}
                                haptic="light"
                                pressedScale={0.98}
                                style={{ gap: theme.spacing.sm }}
                            >
                                <YoText variant="headline" numberOfLines={2}>
                                    {tile.name}
                                </YoText>
                                <YoText
                                    variant="subheadline"
                                    tone="secondary"
                                    numeric
                                >
                                    {tile.goal}
                                </YoText>
                                <PillBadge
                                    label={tile.status.label}
                                    tone={tile.status.tone}
                                />
                            </ScalePressable>
                        </Card>
                    )
                    return (
                        <Fragment key={tile.id}>
                            {card}
                            {index === editorAfter && editing?.schedule ? (
                                <ExerciseWeekdayEditor
                                    key={`${editing.exercise.id}:${editing.schedule.planId}`}
                                    exerciseId={editing.exercise.id}
                                    title={`${editing.exercise.name} · ${ko.exercises.schedule}`}
                                    schedule={editing.schedule}
                                    onChanged={query.reload}
                                    onClose={() => setEditingId(undefined)}
                                />
                            ) : null}
                        </Fragment>
                    )
                })}
            </View>
            <YoText variant="footnote" tone="tertiary">
                {ko.newExercise.motionLater}
            </YoText>
        </Screen>
    )
}

const styles = StyleSheet.create({
    grid: { flexDirection: 'row', flexWrap: 'wrap' },
    tileHeader: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        justifyContent: 'space-between',
    },
    icon: {
        width: 44,
        height: 44,
        alignItems: 'center',
        justifyContent: 'center',
    },
    scheduleBadge: {
        marginLeft: 'auto',
        flexShrink: 1,
        minWidth: 0,
        justifyContent: 'center',
    },
    scheduleLabel: { flexShrink: 1, minWidth: 0 },
})
