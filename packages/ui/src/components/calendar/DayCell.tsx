import { Pressable, StyleSheet, View } from 'react-native'
import { parseIsoDate } from '../../geometry/calendar'
import { Icon } from '../../icons/Icon'
import { YoText } from '../../primitives/YoText'
import { useHaptics } from '../../haptics/HapticsProvider'
import { useTheme } from '../../theme/ThemeProvider'
import { describeRings } from '../rings/ActivityRings'
import { MiniRings } from '../rings/MiniRings'
import type { CalendarDayData, CalendarLabels } from './types'

export interface DayCellProps {
    readonly date: string
    readonly data: CalendarDayData | undefined
    readonly isToday: boolean
    readonly selected: boolean
    readonly ringSize: number
    readonly labels: CalendarLabels
    /** Small weekday letter above the number (week strip only). */
    readonly weekdayLabel?: string
    readonly onSelect?: ((date: string) => void) | undefined
}

/** Spoken description of a calendar day. Exported for tests and custom cells. */
export function describeDay(
    date: string,
    data: CalendarDayData | undefined,
    isToday: boolean,
    labels: CalendarLabels
): string {
    const { month, day } = parseIsoDate(date)
    return [
        labels.date(month, day),
        isToday ? labels.today : undefined,
        data?.rings === undefined
            ? undefined
            : describeRings(data.rings, labels.rings),
        data?.extra === true ? labels.extra : undefined,
    ]
        .filter((s) => s !== undefined)
        .join(', ')
}

const EMPTY_RINGS = { volume: 0, achievement: 0, consistency: 0 }

/** One day: number (today highlighted), mini rings, star for an extra workout. */
export function DayCell({
    date,
    data,
    isToday,
    selected,
    ringSize,
    labels,
    weekdayLabel,
    onSelect,
}: DayCellProps) {
    const theme = useTheme()
    const haptics = useHaptics()
    const { day } = parseIsoDate(date)
    const content = (
        <View
            style={[
                styles.cell,
                {
                    borderRadius: theme.radii.md,
                    backgroundColor: selected
                        ? theme.colors.elevated
                        : 'transparent',
                    minHeight: theme.touch.minTarget,
                },
            ]}
        >
            {weekdayLabel === undefined ? null : (
                <YoText variant="caption" tone="secondary" weight="600">
                    {weekdayLabel}
                </YoText>
            )}
            <View
                style={[
                    styles.number,
                    isToday
                        ? { backgroundColor: theme.colors.ring.volume.solid }
                        : null,
                ]}
            >
                <YoText
                    variant="footnote"
                    numeric
                    weight={isToday ? '700' : '500'}
                    tone={isToday ? 'primary' : 'secondary'}
                >
                    {String(day)}
                </YoText>
            </View>
            <View>
                <MiniRings
                    values={data?.rings ?? EMPTY_RINGS}
                    size={ringSize}
                />
                {data?.extra === true ? (
                    <View style={styles.star}>
                        <Icon
                            name="star"
                            size={Math.max(9, ringSize * 0.36)}
                            color={theme.colors.system.yellow}
                        />
                    </View>
                ) : null}
            </View>
        </View>
    )
    const label = describeDay(date, data, isToday, labels)
    if (onSelect === undefined) {
        return (
            <View accessible accessibilityLabel={label} style={styles.flex}>
                {content}
            </View>
        )
    }
    return (
        <Pressable
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityState={{ selected }}
            onPress={() => {
                void haptics.selection()
                onSelect(date)
            }}
            testID={`day-${date}`}
            style={styles.flex}
        >
            {content}
        </Pressable>
    )
}

const styles = StyleSheet.create({
    flex: { flex: 1 },
    cell: {
        alignItems: 'center',
        paddingVertical: 4,
        gap: 3,
        borderCurve: 'continuous',
    },
    number: {
        minWidth: 22,
        height: 22,
        borderRadius: 11,
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: 3,
    },
    star: { position: 'absolute', top: -4, right: -6 },
})
