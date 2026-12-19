import { ScalePressable, YoText, useTheme, withAlpha } from '@yo/ui'
import { StyleSheet, View } from 'react-native'
import { defined } from '../presentation/defined'

export interface ScaleChoiceProps {
    /** The points of the scale, in order (e.g. 0…10). */
    readonly values: readonly number[]
    /** Nothing is chosen until the user taps (no preselected answer). */
    readonly selected: number | undefined
    readonly onSelect: (value: number | undefined) => void
    /** What is being answered (e.g. `운동 직후 통증`). */
    readonly accessibilityLabel: string
    /** Extra words for a point (e.g. `통증 없음` for 0), read and shown under it. */
    readonly detail?: (value: number) => string | undefined
    /** Tapping the chosen point again clears it (an optional question). */
    readonly clearable?: boolean
    /** Points per row; rows share the width equally. */
    readonly perRow?: number
    readonly testID?: string
}

/**
 * A one-tap numeric scale (RPE 1–10, pain 0–10) composed from `@yo/ui` primitives:
 * every point is a ≥ 44-pt radio with its checked state and the selection haptic, and
 * nothing is chosen until the user answers — an untouched scale is "not answered",
 * never a silent default (trial #5, P11).
 */
export function ScaleChoice({
    values,
    selected,
    onSelect,
    accessibilityLabel,
    detail,
    clearable = false,
    perRow = 6,
    testID,
}: ScaleChoiceProps) {
    const theme = useTheme()
    const rows: number[][] = []
    for (let i = 0; i < values.length; i += perRow)
        rows.push(values.slice(i, i + perRow))
    return (
        <View
            accessibilityRole="radiogroup"
            accessibilityLabel={accessibilityLabel}
            {...defined({ testID })}
            style={[styles.fill, { gap: theme.spacing.sm }]}
        >
            {rows.map((row) => (
                <View
                    key={row[0]}
                    style={[styles.row, { gap: theme.spacing.sm }]}
                >
                    {row.map((value) => {
                        const on = value === selected
                        const extra = detail?.(value)
                        return (
                            <ScalePressable
                                key={value}
                                haptic="selection"
                                onPress={() =>
                                    onSelect(
                                        on && clearable ? undefined : value
                                    )
                                }
                                accessibilityRole="radio"
                                accessibilityState={{ checked: on }}
                                accessibilityLabel={
                                    extra ? `${value}, ${extra}` : String(value)
                                }
                                {...defined({
                                    testID: testID
                                        ? `${testID}.${value}`
                                        : undefined,
                                })}
                                style={[
                                    styles.cell,
                                    {
                                        minHeight: theme.touch.minTarget + 8,
                                        borderRadius: theme.radii.card,
                                        backgroundColor: on
                                            ? withAlpha(
                                                  theme.colors.accent,
                                                  0.22
                                              )
                                            : theme.colors.surface,
                                        borderColor: on
                                            ? theme.colors.accent
                                            : theme.colors.surface,
                                    },
                                ]}
                            >
                                <YoText
                                    variant="title3"
                                    rounded
                                    numeric
                                    {...defined({
                                        color: on
                                            ? theme.colors.accent
                                            : undefined,
                                    })}
                                >
                                    {value}
                                </YoText>
                                {extra ? (
                                    <YoText variant="caption" tone="secondary">
                                        {extra}
                                    </YoText>
                                ) : null}
                            </ScalePressable>
                        )
                    })}
                    {/* Keeps the cells of a short last row the same width. */}
                    {Array.from({ length: perRow - row.length }, (_, i) => (
                        <View key={`gap-${i}`} style={styles.cellSpace} />
                    ))}
                </View>
            ))}
        </View>
    )
}

const styles = StyleSheet.create({
    fill: { alignSelf: 'stretch' },
    row: { flexDirection: 'row' },
    cell: {
        flex: 1,
        borderWidth: 1.5,
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 6,
    },
    cellSpace: { flex: 1 },
})
