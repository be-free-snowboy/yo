import { Result } from '@yo/domain'
import {
    CalendarMonth,
    Card,
    InsetGroupedList,
    ListRow,
    TrendChart,
    YoText,
    useTheme,
} from '@yo/ui'
import { useRouter } from 'expo-router'
import { View } from 'react-native'
import { ErrorNotice } from '../../components/ErrorNotice'
import { LoadingState } from '../../components/LoadingState'
import { RingSummary } from '../../components/RingSummary'
import { Screen } from '../../components/Screen'
import { SectionTitle } from '../../components/SectionTitle'
import { useYo } from '../../composition/YoProvider'
import { ko } from '../../copy/ko'
import { useFocusReload } from '../../hooks/useFocusReload'
import { useQuery } from '../../hooks/useQuery'
import { Routes } from '../../navigation/routes'
import {
    CALENDAR_LABELS,
    toCalendarModel,
    toWeekReportModel,
} from '../../presentation/report-model'

/**
 * 리포트 (spec "리포트: 링, 캘린더, 피드백, 통계"): this week's three rings and feedback, the
 * month calendar with a mini ring per day (★ for unplanned workouts) and week rings,
 * and each exercise's weekly trend with its Theil–Sen line and goal-change markers.
 */
export function ReportScreen() {
    const app = useYo()
    const router = useRouter()
    const theme = useTheme()
    const query = useQuery(async () => {
        const [week, month, progress, preferences] = await Promise.all([
            app.weekReport.execute({}),
            app.monthCalendar.execute({}),
            app.exerciseProgress.execute({ weeks: 6 }),
            app.preferences.execute(),
        ])
        if (!week.ok) return Result.err(week.error)
        if (!month.ok) return Result.err(month.error)
        if (!progress.ok) return Result.err(progress.error)
        if (!preferences.ok) return Result.err(preferences.error)
        return Result.ok({
            week: toWeekReportModel(week.value),
            calendar: toCalendarModel(month.value),
            progress: progress.value,
            weekStartsOn: preferences.value.weekStartsOn,
        })
    }, [app])
    useFocusReload(query.reload)
    if (query.status === 'loading') return <LoadingState />
    if (query.status === 'failed')
        return (
            <Screen>
                <ErrorNotice error={query.error} onRetry={query.reload} />
            </Screen>
        )
    const { week, calendar, progress, weekStartsOn } = query.value

    return (
        <Screen testID="report.screen" onRefresh={query.reload}>
            {week.rings ? (
                <RingSummary title={ko.report.week} values={week.rings} />
            ) : (
                <YoText variant="subheadline" tone="secondary">
                    {ko.report.noPlan}
                </YoText>
            )}
            {week.feedback.length > 0 ? (
                <Card title={ko.report.feedback}>
                    <View style={{ gap: theme.spacing.sm }}>
                        {week.feedback.map((s) => (
                            <YoText key={s} variant="body">
                                {s}
                            </YoText>
                        ))}
                        {week.perExercise.map((s) => (
                            <YoText
                                key={s}
                                variant="subheadline"
                                tone="secondary"
                            >
                                {s}
                            </YoText>
                        ))}
                        {week.recountHints.map((s) => (
                            <YoText
                                key={s}
                                variant="footnote"
                                color={theme.colors.system.orange}
                            >
                                {s}
                            </YoText>
                        ))}
                    </View>
                </Card>
            ) : null}
            <InsetGroupedList>
                <ListRow
                    title={ko.report.weeklyReview}
                    onPress={() => router.push(Routes.review)}
                />
            </InsetGroupedList>
            <SectionTitle title={ko.report.calendar} />
            <CalendarMonth
                month={calendar.month}
                weekStartsOn={weekStartsOn}
                days={calendar.days}
                weekSummaries={calendar.weekSummaries}
                onSelectDate={(date) => router.push(Routes.day(date))}
                weekdayLabels={ko.weekdays}
                labels={CALENDAR_LABELS}
                testID="report.calendar"
            />
            {week.lacking.length > 0 ? (
                <Card title={ko.report.muscleBalance}>
                    <YoText variant="subheadline" tone="secondary">
                        {`${ko.report.lacking}: ${week.lacking.join(', ')}`}
                    </YoText>
                </Card>
            ) : null}
            <SectionTitle title={ko.report.trends} />
            {progress.map((p) =>
                p.trend.weeks.some((w) => w.volume > 0) ? (
                    <Card key={p.exercise.id} title={p.exercise.name}>
                        <TrendChart
                            values={p.trend.weeks.map((w) => w.volume)}
                            {...(p.trend.line
                                ? {
                                      trend: {
                                          slope: p.trend.line.slope,
                                          intercept: p.trend.line.intercept,
                                      },
                                  }
                                : {})}
                            goalChanges={p.trend.weeks.flatMap((w, i) =>
                                w.goalChanged ? [i] : []
                            )}
                            accessibilityLabel={ko.report.trendLabel(
                                p.exercise.name
                            )}
                            color={theme.colors.ring.achievement.solid}
                        />
                    </Card>
                ) : null
            )}
        </Screen>
    )
}
