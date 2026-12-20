import { useMemo } from 'react'
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native'
import { buildMonthGrid, type Weekday } from '../../geometry/calendar'
import { defined } from '../../internal/props'
import { YoText } from '../../primitives/YoText'
import { useTheme } from '../../theme/ThemeProvider'
import { describeRings, type RingValues } from '../rings/ActivityRings'
import { MiniRings } from '../rings/MiniRings'
import { DayCell } from './DayCell'
import {
    DEFAULT_CALENDAR_LABELS,
    DEFAULT_WEEKDAY_LABELS,
    type CalendarDays,
    type CalendarLabels,
    type WeekdayLabels,
} from './types'

/** Optional trailing summary per week row (week rings, number of changed goals). */
export interface WeekSummary {
    readonly rings?: RingValues
    readonly changedGoals?: number
}

export interface CalendarMonthProps {
    /** `YYYY-MM`. */
    readonly month: string
    readonly weekStartsOn: Weekday
    readonly days: CalendarDays
    readonly today?: string
    readonly selectedDate?: string
    readonly onSelectDate?: (date: string) => void
    /** Keyed by the ISO date of the week's first cell (see `buildMonthGrid`). */
    readonly weekSummaries?: Readonly<Record<string, WeekSummary>>
    readonly ringSize?: number
    readonly weekdayLabels?: WeekdayLabels
    readonly labels?: CalendarLabels
    readonly style?: StyleProp<ViewStyle>
    readonly testID?: string
}

/** Month grid of day rings (Report tab). Only the weeks the month touches are shown. */
export function CalendarMonth({
    month,
    weekStartsOn,
    days,
    today,
    selectedDate,
    onSelectDate,
    weekSummaries,
    ringSize = 28,
    weekdayLabels = DEFAULT_WEEKDAY_LABELS,
    labels = DEFAULT_CALENDAR_LABELS,
    style,
    testID,
}: CalendarMonthProps) {
    const theme = useTheme()
    const grid = useMemo(
        () => buildMonthGrid(month, weekStartsOn),
        [month, weekStartsOn]
    )
    const withSummary = weekSummaries !== undefined
    return (
        <View
            {...defined({ testID })}
            style={[{ gap: theme.spacing.xs }, style]}
        >
            <View
                style={styles.row}
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
            >
                {grid.weekdays.map((weekday) => (
                    <YoText
                        key={weekday}
                        variant="caption"
                        tone="secondary"
                        weight="600"
                        align="center"
                        style={styles.flex}
                    >
                        {weekdayLabels[weekday]}
                    </YoText>
                ))}
                {withSummary ? (
                    <YoText
                        variant="caption"
                        tone="secondary"
                        weight="600"
                        align="center"
                        style={styles.flex}
                    >
                        {labels.week}
                    </YoText>
                ) : null}
            </View>
            {grid.weeks.map((week) => {
                const summary = weekSummaries?.[week.start]
                return (
                    <View
                        key={week.start}
                        style={styles.row}
                        testID={`week-${week.start}`}
                    >
                        {week.cells.map((cell) =>
                            cell.inMonth ? (
                                <DayCell
                                    key={cell.date}
                                    date={cell.date}
                                    data={days[cell.date]}
                                    isToday={cell.date === today}
                                    selected={cell.date === selectedDate}
                                    ringSize={ringSize}
                                    labels={labels}
                                    onSelect={onSelectDate}
                                />
                            ) : (
                                <View key={cell.date} style={styles.flex} />
                            )
                        )}
                        {withSummary ? (
                            <WeekSummaryCell
                                summary={summary}
                                ringSize={ringSize}
                                labels={labels}
                            />
                        ) : null}
                    </View>
                )
            })}
        </View>
    )
}

function WeekSummaryCell({
    summary,
    ringSize,
    labels,
}: {
    readonly summary: WeekSummary | undefined
    readonly ringSize: number
    readonly labels: CalendarLabels
}) {
    const theme = useTheme()
    if (summary === undefined) return <View style={styles.flex} />
    const changed = summary.changedGoals ?? 0
    const spoken = [
        labels.week,
        summary.rings === undefined
            ? undefined
            : describeRings(summary.rings, labels.rings),
        changed > 0 ? labels.changedGoals(changed) : undefined,
    ]
        .filter((s) => s !== undefined)
        .join(', ')
    return (
        <View
            accessible
            accessibilityLabel={spoken}
            style={[
                styles.flex,
                styles.summary,
                {
                    backgroundColor: theme.colors.surface,
                    borderRadius: theme.radii.md,
                },
            ]}
        >
            {summary.rings === undefined ? null : (
                <MiniRings values={summary.rings} size={ringSize} />
            )}
            {changed > 0 ? (
                <YoText
                    variant="caption"
                    weight="700"
                    numeric
                    color={theme.colors.accent}
                >
                    {`Δ${changed}`}
                </YoText>
            ) : null}
        </View>
    )
}

const styles = StyleSheet.create({
    row: { flexDirection: 'row', alignItems: 'stretch' },
    flex: { flex: 1 },
    summary: {
        alignItems: 'center',
        justifyContent: 'center',
        gap: 2,
        paddingVertical: 4,
        borderCurve: 'continuous',
    },
})
