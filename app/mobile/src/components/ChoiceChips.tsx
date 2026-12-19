import { ScalePressable, YoText, useTheme, withAlpha } from '@yo/ui'
import { StyleSheet, View } from 'react-native'
import { defined } from '../presentation/defined'

export interface Choice<T extends string> {
    readonly value: T
    readonly label: string
    readonly detail?: string
}

export interface ChoiceChipsProps<T extends string> {
    readonly choices: readonly Choice<T>[]
    readonly selected: readonly T[]
    readonly onToggle: (value: T) => void
    /** One answer (radio) or several (checkboxes). */
    readonly mode: 'single' | 'multiple'
    readonly accessibilityLabel: string
    /** Large rows (onboarding goals) instead of wrapping chips. */
    readonly layout?: 'chips' | 'rows'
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
    testID,
}: ChoiceChipsProps<T>) {
    const theme = useTheme()
    const rows = layout === 'rows'
    return (
        <View
            accessibilityRole={mode === 'single' ? 'radiogroup' : 'list'}
            accessibilityLabel={accessibilityLabel}
            {...defined({ testID })}
            style={rows ? { gap: theme.spacing.sm } : styles.wrap}
        >
            {choices.map((choice) => {
                const on = selected.includes(choice.value)
                return (
                    <ScalePressable
                        key={choice.value}
                        haptic="selection"
                        onPress={() => onToggle(choice.value)}
                        accessibilityRole={
                            mode === 'single' ? 'radio' : 'checkbox'
                        }
                        accessibilityState={{ checked: on }}
                        accessibilityLabel={
                            choice.detail
                                ? `${choice.label}, ${choice.detail}`
                                : choice.label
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
                                    : theme.colors.surface,
                                borderColor: on
                                    ? theme.colors.accent
                                    : theme.colors.surface,
                                paddingHorizontal: theme.spacing.lg,
                            },
                        ]}
                    >
                        <YoText
                            variant={rows ? 'headline' : 'callout'}
                            {...defined({
                                color: on ? theme.colors.accent : undefined,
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
