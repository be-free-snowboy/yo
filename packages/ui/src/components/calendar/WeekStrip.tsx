import { useMemo } from 'react'
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native'
import { weekDates, weekdayOf, type Weekday } from '../../geometry/calendar'
import { defined } from '../../internal/props'
import { DayCell } from './DayCell'
import {
    DEFAULT_CALENDAR_LABELS,
    DEFAULT_WEEKDAY_LABELS,
    type CalendarDays,
    type CalendarLabels,
    type WeekdayLabels,
} from './types'

export interface WeekStripProps {
    /** Any ISO date inside the week to show. */
    readonly weekOf: string
    readonly weekStartsOn: Weekday
    readonly days: CalendarDays
    readonly today?: string
    readonly selectedDate?: string
    readonly onSelectDate?: (date: string) => void
    readonly ringSize?: number
    readonly weekdayLabels?: WeekdayLabels
    readonly labels?: CalendarLabels
    readonly style?: StyleProp<ViewStyle>
    readonly testID?: string
}

/** Seven days with weekday letters and mini rings (the Today tab's week view). */
export function WeekStrip({
    weekOf,
    weekStartsOn,
    days,
    today,
    selectedDate,
    onSelectDate,
    ringSize = 30,
    weekdayLabels = DEFAULT_WEEKDAY_LABELS,
    labels = DEFAULT_CALENDAR_LABELS,
    style,
    testID,
}: WeekStripProps) {
    const dates = useMemo(
        () => weekDates(weekOf, weekStartsOn),
        [weekOf, weekStartsOn]
    )
    return (
        <View {...defined({ testID })} style={[styles.row, style]}>
            {dates.map((date) => (
                <DayCell
                    key={date}
                    date={date}
                    data={days[date]}
                    isToday={date === today}
                    selected={date === selectedDate}
                    ringSize={ringSize}
                    labels={labels}
                    weekdayLabel={weekdayLabels[weekdayOf(date)]}
                    onSelect={onSelectDate}
                />
            ))}
        </View>
    )
}

const styles = StyleSheet.create({
    row: { flexDirection: 'row', alignItems: 'stretch' },
})
