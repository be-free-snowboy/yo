import { Result, LocalDate } from '@yo/domain'
import { Card, PillBadge, TrafficLight, YoText, useTheme } from '@yo/ui'
import { useLocalSearchParams } from 'expo-router'
import { StyleSheet, View } from 'react-native'
import { ErrorNotice } from '../../components/ErrorNotice'
import { LoadingState } from '../../components/LoadingState'
import { Screen } from '../../components/Screen'
import { useYo } from '../../composition/YoProvider'
import { ko } from '../../copy/ko'
import { useQuery } from '../../hooks/useQuery'
import { formatDate } from '../../presentation/format'

/**
 * "날짜를 누르면 그날의 운동, 세트별 기록, RPE, 통증 기록이 나옵니다" (spec "캘린더").
 */
export function DayDetailScreen() {
    const app = useYo()
    const theme = useTheme()
    const { date } = useLocalSearchParams<{ date: string }>()
    const query = useQuery(async () => {
        const day = LocalDate.parse(date)
        if (!day.ok) return Result.err(day.error)
        const [sessions, exercises] = await Promise.all([
            app.dayDetail.execute({ date: day.value }),
            app.exercises.execute(),
        ])
        if (!sessions.ok) return Result.err(sessions.error)
        const names = new Map(
            (exercises.ok ? exercises.value : []).map((s) => [
                s.exercise.id,
                s.exercise.name,
            ])
        )
        return Result.ok({ day: day.value, sessions: sessions.value, names })
    }, [app, date])
    if (query.status === 'loading') return <LoadingState />
    if (query.status === 'failed')
        return (
            <Screen>
                <ErrorNotice error={query.error} onRetry={query.reload} />
            </Screen>
        )
    const { day, sessions, names } = query.value
    return (
        <Screen testID="day.screen">
            <YoText variant="title1" rounded accessibilityRole="header">
                {formatDate(day)}
            </YoText>
            {sessions.length === 0 ? (
                <YoText variant="body" tone="secondary">
                    {ko.report.noSessions}
                </YoText>
            ) : null}
            {sessions.map((session) => (
                <Card key={session.id}>
                    <View
                        style={[
                            styles.row,
                            {
                                gap: theme.spacing.xs,
                                marginBottom: theme.spacing.sm,
                            },
                        ]}
                    >
                        {session.rpe !== undefined ? (
                            <PillBadge label={ko.report.rpe(session.rpe)} />
                        ) : null}
                        {session.painAfter !== undefined ? (
                            <PillBadge
                                label={ko.report.painAfter(session.painAfter)}
                            />
                        ) : null}
                        {session.painNextMorning !== undefined ? (
                            <PillBadge
                                label={ko.report.painMorning(
                                    session.painNextMorning
                                )}
                            />
                        ) : null}
                        {session.minimal ? (
                            <PillBadge label={ko.report.minimal} tone="info" />
                        ) : null}
                    </View>
                    {session.setLogs.map((log) => (
                        <View
                            key={`${log.setPieceId}.${log.setIndex}`}
                            style={[
                                styles.row,
                                styles.between,
                                { paddingVertical: theme.spacing.xxs },
                            ]}
                        >
                            <YoText variant="body">
                                {`${names.get(log.exerciseId) ?? log.exerciseId} · ${log.setIndex + 1}세트`}
                            </YoText>
                            <YoText variant="body" rounded numeric>
                                {`${log.achieved}/${log.target}${log.targetType === 'reps' ? '회' : '초'}`}
                            </YoText>
                        </View>
                    ))}
                    {session.light ? (
                        <TrafficLight
                            light={session.light}
                            label={ko.summary.light[session.light]}
                            names={ko.summary.light}
                            style={{ marginTop: theme.spacing.md }}
                        />
                    ) : null}
                </Card>
            ))}
        </Screen>
    )
}

const styles = StyleSheet.create({
    row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center' },
    between: { justifyContent: 'space-between' },
})
