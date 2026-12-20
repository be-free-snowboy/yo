import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native'
import { deltaDirection, formatSigned } from '../../geometry/format'
import { Icon } from '../../icons/Icon'
import { defined } from '../../internal/props'
import { YoText } from '../../primitives/YoText'
import { useTheme } from '../../theme/ThemeProvider'

/** Whether a rising value is good news (volume) or bad news (pain). */
export type DeltaPolarity = 'higherIsBetter' | 'lowerIsBetter' | 'neutral'

export interface StatTileProps {
    readonly label: string
    readonly value: string | number
    readonly unit?: string
    /** Colour of the value (ring colours for ring stats). */
    readonly tint?: string
    /** Change versus the previous period. */
    readonly delta?: number
    /** Display text for the delta; defaults to `+3` / `−2`. */
    readonly deltaText?: string
    readonly polarity?: DeltaPolarity
    readonly footnote?: string
    readonly style?: StyleProp<ViewStyle>
    readonly testID?: string
}

/** A Fitness-style metric: small label, big rounded value with unit, delta arrow. */
export function StatTile({
    label,
    value,
    unit,
    tint,
    delta,
    deltaText,
    polarity = 'higherIsBetter',
    footnote,
    style,
    testID,
}: StatTileProps) {
    const theme = useTheme()
    const direction = delta === undefined ? 'flat' : deltaDirection(delta)
    const good =
        polarity === 'neutral' || direction === 'flat'
            ? null
            : (direction === 'up') === (polarity === 'higherIsBetter')
    const deltaColor =
        good === null
            ? theme.colors.label.secondary
            : good
              ? theme.colors.system.green
              : theme.colors.system.red
    const shownDelta =
        delta === undefined ? undefined : (deltaText ?? formatSigned(delta))
    const spoken = [label, `${value}${unit ?? ''}`, shownDelta, footnote]
        .filter((s) => s !== undefined)
        .join(', ')

    return (
        <View
            accessible
            accessibilityRole="text"
            accessibilityLabel={spoken}
            {...defined({ testID })}
            style={[
                styles.tile,
                {
                    backgroundColor: theme.colors.surface,
                    borderRadius: theme.radii.card,
                    padding: theme.spacing.lg,
                },
                style,
            ]}
        >
            <YoText variant="subheadline" tone="secondary" numberOfLines={1}>
                {label}
            </YoText>
            <View style={styles.valueRow}>
                <YoText
                    variant="title1"
                    rounded
                    numeric
                    {...defined({ color: tint })}
                >
                    {String(value)}
                </YoText>
                {unit === undefined ? null : (
                    <YoText
                        variant="headline"
                        rounded
                        {...defined({ color: tint })}
                    >
                        {unit}
                    </YoText>
                )}
            </View>
            {shownDelta === undefined ? null : (
                <View style={styles.deltaRow}>
                    {direction === 'flat' ? null : (
                        <Icon
                            name={direction === 'up' ? 'arrowUp' : 'arrowDown'}
                            size={14}
                            weight={3}
                            color={deltaColor}
                        />
                    )}
                    <YoText
                        variant="footnote"
                        weight="600"
                        numeric
                        color={deltaColor}
                    >
                        {shownDelta}
                    </YoText>
                </View>
            )}
            {footnote === undefined ? null : (
                <YoText variant="footnote" tone="tertiary">
                    {footnote}
                </YoText>
            )}
        </View>
    )
}

const styles = StyleSheet.create({
    tile: { gap: 2, borderCurve: 'continuous', flexGrow: 1 },
    valueRow: { flexDirection: 'row', alignItems: 'baseline', gap: 3 },
    deltaRow: { flexDirection: 'row', alignItems: 'center', gap: 3 },
})
