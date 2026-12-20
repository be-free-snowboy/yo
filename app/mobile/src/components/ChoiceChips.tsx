import { ScalePressable, YoText, useTheme, withAlpha } from '@yo/ui'
import { StyleSheet, View } from 'react-native'
import { defined } from '../presentation/defined'

export interface Choice<T extends string> {
    readonly value: T
    readonly label: string
    readonly detail?: string
    readonly accessibilityLabel?: string
    readonly disabled?: boolean
}

export interface ChoiceChipsProps<T extends string> {
    readonly choices: readonly Choice<T>[]
    readonly selected: readonly T[]
    readonly onToggle: (value: T) => void
    /** One answer (radio) or several (checkboxes). */
    readonly mode: 'single' | 'multiple'
    readonly accessibilityLabel: string
    readonly layout?: 'chips' | 'rows' | 'weekdays'
    readonly disabled?: boolean
    readonly testID?: string
}

/**
 * Selectable chips / rows composed from `@yo/ui` primitives (the library has no
 * multi-select control). Each option is a ≥ 44 pt target announced as a checkbox or
 * radio with its checked state, and plays the selection haptic.
 */
export function ChoiceChips<T extends string>({
    choices,
    selected,
    onToggle,
    mode,
    accessibilityLabel,
    layout = 'chips',
    disabled = false,
    testID,
}: ChoiceChipsProps<T>) {
    const theme = useTheme()
    const rows = layout === 'rows'
    const weekdays = layout === 'weekdays'
    const background = weekdays ? theme.colors.elevated : theme.colors.surface
    const border = weekdays ? theme.colors.separator : theme.colors.surface
    return (
        <View
            accessibilityRole={mode === 'single' ? 'radiogroup' : 'list'}
            accessibilityLabel={accessibilityLabel}
            {...defined({ testID })}
            style={[
                rows ? { gap: theme.spacing.sm } : styles.wrap,
                weekdays && {
                    gap: theme.spacing.sm,
                    columnGap: 0,
                    justifyContent: 'space-between',
                },
            ]}
        >
            {choices.map((choice) => {
                const on = selected.includes(choice.value)
                const inactive = disabled || choice.disabled === true
                return (
                    <ScalePressable
                        key={choice.value}
                        haptic="selection"
                        onPress={() => onToggle(choice.value)}
                        accessibilityRole={
                            mode === 'single' ? 'radio' : 'checkbox'
                        }
                        disabled={inactive}
                        accessibilityState={{ checked: on, disabled: inactive }}
                        accessibilityLabel={
                            choice.accessibilityLabel ??
                            (choice.detail
                                ? `${choice.label}, ${choice.detail}`
                                : choice.label)
                        }
                        style={[
                            rows ? styles.row : styles.chip,
                            {
                                minHeight: rows
                                    ? theme.touch.largeTarget
                                    : theme.touch.minTarget,
                                borderRadius: rows
                                    ? theme.radii.card
                                    : theme.radii.pill,
                                backgroundColor: on
                                    ? withAlpha(theme.colors.accent, 0.22)
                                    : background,
                                borderColor: on ? theme.colors.accent : border,
                                paddingHorizontal: weekdays
                                    ? theme.spacing.xs
                                    : theme.spacing.lg,
                            },
                            weekdays && {
                                minWidth: theme.touch.minTarget,
                                alignItems: 'center',
                                opacity: choice.disabled ? 0.55 : 1,
                            },
                        ]}
                    >
                        <YoText
                            variant={rows ? 'headline' : 'callout'}
                            {...defined({
                                color: on ? theme.colors.accent : undefined,
                                weight: weekdays ? ('600' as const) : undefined,
                            })}
                        >
                            {choice.label}
                        </YoText>
                        {rows && choice.detail ? (
                            <YoText variant="subheadline" tone="secondary">
                                {choice.detail}
                            </YoText>
                        ) : null}
                    </ScalePressable>
                )
            })}
        </View>
    )
}

const styles = StyleSheet.create({
    wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    chip: { borderWidth: 1.5, justifyContent: 'center' },
    row: {
        borderWidth: 1.5,
        justifyContent: 'center',
        paddingVertical: 12,
        gap: 2,
    },
})
