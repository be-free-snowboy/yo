import type { ReactNode } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import { Icon, type IconName } from '../../icons/Icon'
import { defined } from '../../internal/props'
import { YoText } from '../../primitives/YoText'
import { useHaptics } from '../../haptics/HapticsProvider'
import { useTheme } from '../../theme/ThemeProvider'
import { Toggle } from '../controls/Toggle'

export type ListRowAccessory = 'chevron' | 'checkmark' | 'none'

export interface ListRowProps {
    readonly title: string
    readonly subtitle?: string
    /** Trailing value text (`3일`, `07:30`). */
    readonly value?: string
    /** Leading glyph on a rounded colour tile, as in iOS Settings. */
    readonly icon?: { readonly name: IconName; readonly color: string }
    /** Default: chevron when pressable, none otherwise. */
    readonly accessory?: ListRowAccessory
    /** Renders a trailing switch; the row itself is then not pressable. */
    readonly switchValue?: boolean
    readonly onSwitchChange?: (value: boolean) => void
    readonly onPress?: () => void
    readonly destructive?: boolean
    readonly disabled?: boolean
    /** Custom trailing element (replaces value and accessory). */
    readonly trailing?: ReactNode
    readonly testID?: string
}

/** One row of an inset grouped list: ≥ 44 pt, highlight on press, iOS accessories. */
export function ListRow({
    title,
    subtitle,
    value,
    icon,
    accessory,
    switchValue,
    onSwitchChange,
    onPress,
    destructive = false,
    disabled = false,
    trailing,
    testID,
}: ListRowProps) {
    const theme = useTheme()
    const haptics = useHaptics()
    const hasSwitch = switchValue !== undefined
    const pressable = onPress !== undefined && !hasSwitch
    const shownAccessory = accessory ?? (pressable ? 'chevron' : 'none')
    const titleColor = destructive ? theme.colors.system.red : undefined

    const body = (pressed: boolean) => (
        <View
            style={[
                styles.row,
                {
                    minHeight: theme.touch.minTarget,
                    paddingHorizontal: theme.spacing.lg,
                    gap: theme.spacing.md,
                    backgroundColor: pressed
                        ? theme.colors.highlight
                        : 'transparent',
                    opacity: disabled ? 0.38 : 1,
                },
            ]}
        >
            {icon === undefined ? null : (
                <View
                    style={[styles.iconTile, { backgroundColor: icon.color }]}
                >
                    <Icon name={icon.name} size={18} color="#FFFFFF" />
                </View>
            )}
            <View style={styles.texts}>
                <YoText
                    variant="body"
                    {...defined({ color: titleColor })}
                    numberOfLines={2}
                >
                    {title}
                </YoText>
                {subtitle === undefined ? null : (
                    <YoText variant="footnote" tone="secondary">
                        {subtitle}
                    </YoText>
                )}
            </View>
            {trailing ?? (
                <>
                    {value === undefined ? null : (
                        <YoText
                            variant="body"
                            tone="secondary"
                            numeric
                            numberOfLines={1}
                        >
                            {value}
                        </YoText>
                    )}
                    {hasSwitch ? (
                        <Toggle
                            value={switchValue}
                            accessibilityLabel={title}
                            disabled={disabled}
                            onValueChange={(next) => onSwitchChange?.(next)}
                            {...defined({
                                testID:
                                    testID === undefined
                                        ? undefined
                                        : `${testID}-switch`,
                            })}
                        />
                    ) : null}
                    {shownAccessory === 'chevron' ? (
                        <Icon
                            name="chevronRight"
                            size={16}
                            weight={3}
                            color={theme.colors.label.tertiary}
                        />
                    ) : null}
                    {shownAccessory === 'checkmark' ? (
                        <Icon
                            name="check"
                            size={18}
                            weight={3}
                            color={theme.colors.accent}
                        />
                    ) : null}
                </>
            )}
        </View>
    )

    if (!pressable) {
        return (
            <View
                accessible={!hasSwitch}
                {...(hasSwitch
                    ? {}
                    : {
                          accessibilityLabel: [title, subtitle, value]
                              .filter((s) => s !== undefined)
                              .join(', '),
                          accessibilityState: {
                              selected: shownAccessory === 'checkmark',
                          },
                      })}
                {...defined({ testID })}
            >
                {body(false)}
            </View>
        )
    }

    return (
        <Pressable
            accessibilityRole="button"
            accessibilityLabel={[title, subtitle, value]
                .filter((s) => s !== undefined)
                .join(', ')}
            accessibilityState={{
                disabled,
                selected: shownAccessory === 'checkmark',
            }}
            disabled={disabled}
            onPress={() => {
                void haptics.selection()
                onPress()
            }}
            {...defined({ testID })}
        >
            {({ pressed }) => body(pressed)}
        </Pressable>
    )
}

const styles = StyleSheet.create({
    row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 11 },
    iconTile: {
        width: 29,
        height: 29,
        borderRadius: 7,
        alignItems: 'center',
        justifyContent: 'center',
        borderCurve: 'continuous',
    },
    texts: { flex: 1, gap: 2 },
})
