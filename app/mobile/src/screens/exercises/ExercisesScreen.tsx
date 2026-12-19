import { Card, Icon, PillBadge, YoText, useTheme } from '@yo/ui'
import { useRouter } from 'expo-router'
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

/**
 * 운동 (spec "운동 목록 / 편집"): an icon grid with each exercise's current goal and
 * whether a motion template counts it. Tapping opens its goal and enrollment.
 */
export function ExercisesScreen() {
    const app = useYo()
    const router = useRouter()
    const theme = useTheme()
    const { width, fontScale } = useWindowDimensions()
    const query = useQuery(() => app.exercises.execute(), [app])
    useFocusReload(query.reload)
    if (query.status === 'loading') return <LoadingState />
    if (query.status === 'failed')
        return (
            <Screen>
                <ErrorNotice error={query.error} onRetry={query.reload} />
            </Screen>
        )
    // Two columns, one when Dynamic Type is very large.
    const columns = fontScale > 1.6 ? 1 : 2
    const tileWidth =
        (width - theme.spacing.lg * 2 - theme.spacing.md * (columns - 1)) /
        columns
    return (
        <Screen testID="exercises.screen" onRefresh={query.reload}>
            <View style={[styles.grid, { gap: theme.spacing.md }]}>
                {query.value.map(toExerciseTile).map((tile) => (
                    <Card
                        key={tile.id}
                        style={{ width: tileWidth }}
                        onPress={() => router.push(Routes.exercise(tile.id))}
                        accessibilityLabel={`${tile.name}, ${tile.goal}, ${tile.status.label}`}
                        testID={`exercise.${tile.id}`}
                    >
                        <View style={{ gap: theme.spacing.sm }}>
                            <View
                                style={[
                                    styles.icon,
                                    {
                                        backgroundColor: theme.colors.elevated,
                                        borderRadius: theme.radii.md,
                                    },
                                ]}
                            >
                                <Icon
                                    name="figure"
                                    size={28}
                                    color={theme.colors.ring.achievement.solid}
                                />
                            </View>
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
                        </View>
                    </Card>
                ))}
            </View>
            <YoText variant="footnote" tone="tertiary">
                {ko.newExercise.motionLater}
            </YoText>
        </Screen>
    )
}

const styles = StyleSheet.create({
    grid: { flexDirection: 'row', flexWrap: 'wrap' },
    icon: {
        width: 44,
        height: 44,
        alignItems: 'center',
        justifyContent: 'center',
    },
})
