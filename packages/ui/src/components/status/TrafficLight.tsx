import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native'
import { defined } from '../../internal/props'
import { YoText } from '../../primitives/YoText'
import { withAlpha, type TrafficLightColor } from '../../theme/colors'
import { useTheme } from '../../theme/ThemeProvider'

export type TrafficLightNames = Readonly<Record<TrafficLightColor, string>>

export const DEFAULT_LIGHT_NAMES: TrafficLightNames = Object.freeze({
    green: '초록',
    yellow: '노랑',
    red: '빨강',
})

const ORDER: readonly TrafficLightColor[] = ['green', 'yellow', 'red']

export interface TrafficLightProps {
    /** The pain traffic light computed by the coach (P3). */
    readonly light: TrafficLightColor
    /** What the light means, e.g. `계속 진행`, `유지`, `중단`. */
    readonly label: string
    readonly description?: string
    readonly names?: TrafficLightNames
    readonly size?: number
    readonly style?: StyleProp<ViewStyle>
    readonly testID?: string
}

/**
 * Pain traffic-light indicator: three lamps with the active one lit, plus its meaning.
 * Colour is never the only signal — the label carries the meaning for colour-blind
 * users and VoiceOver.
 */
export function TrafficLight({
    light,
    label,
    description,
    names = DEFAULT_LIGHT_NAMES,
    size = 16,
    style,
    testID,
}: TrafficLightProps) {
    const theme = useTheme()
    const color = theme.colors.light[light]
    return (
        <View
            accessible
            accessibilityRole="text"
            accessibilityLabel={[`${names[light]}: ${label}`, description]
                .filter((s) => s !== undefined)
                .join('. ')}
            {...defined({ testID })}
            style={[styles.row, { gap: theme.spacing.md }, style]}
        >
            <View
                style={[
                    styles.housing,
                    {
                        gap: size * 0.4,
                        padding: size * 0.35,
                        borderRadius: size,
                    },
                    { backgroundColor: theme.colors.elevated },
                ]}
            >
                {ORDER.map((lamp) => {
                    const lit = lamp === light
                    const lampColor = theme.colors.light[lamp]
                    return (
                        <View
                            key={lamp}
                            testID={
                                testID === undefined
                                    ? undefined
                                    : `${testID}-${lamp}${lit ? '-lit' : ''}`
                            }
                            style={{
                                width: size,
                                height: size,
                                borderRadius: size / 2,
                                backgroundColor: lit
                                    ? lampColor
                                    : withAlpha(lampColor, 0.18),
                                shadowColor: lampColor,
                                shadowOpacity: lit ? 0.9 : 0,
                                shadowRadius: size * 0.6,
                                shadowOffset: { width: 0, height: 0 },
                            }}
                        />
                    )
                })}
            </View>
            <View style={styles.text}>
                <YoText variant="headline" color={color}>
                    {label}
                </YoText>
                {description === undefined ? null : (
                    <YoText variant="footnote" tone="secondary">
                        {description}
                    </YoText>
                )}
            </View>
        </View>
    )
}

const styles = StyleSheet.create({
    row: { flexDirection: 'row', alignItems: 'center' },
    housing: { flexDirection: 'row' },
    text: { flexShrink: 1 },
})
