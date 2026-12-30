import type { ReactNode } from 'react'
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native'
import { defined } from '../../internal/props'
import { ScalePressable } from '../../primitives/ScalePressable'
import { YoText } from '../../primitives/YoText'
import { useTheme } from '../../theme/ThemeProvider'

export interface CardProps {
    readonly children: ReactNode
    /** Optional headline inside the card (e.g. `활동`). */
    readonly title?: string
    readonly titleColor?: string
    /** Makes the whole card a button with the Fitness "squish". */
    readonly onPress?: () => void
    /** Required with `onPress`: what the card opens. */
    readonly accessibilityLabel?: string
    readonly padding?: number
    readonly style?: StyleProp<ViewStyle>
    readonly testID?: string
}

/** Grouped surface card with continuous corners (Fitness summary tiles). */
export function Card({
    children,
    title,
    titleColor,
    onPress,
    accessibilityLabel,
    padding,
    style,
    testID,
}: CardProps) {
    const theme = useTheme()
    const surface: ViewStyle = {
        backgroundColor: theme.colors.surface,
        borderRadius: theme.radii.card,
        padding: padding ?? theme.spacing.lg,
        gap: theme.spacing.sm,
    }
    const content = (
        <>
            {title === undefined ? null : (
                <YoText
                    variant="headline"
                    accessibilityRole="header"
                    {...defined({ color: titleColor })}
                >
                    {title}
                </YoText>
            )}
            {children}
        </>
    )
    if (onPress === undefined) {
        return (
            <View
                {...defined({ testID })}
                style={[styles.card, surface, style]}
            >
                {content}
            </View>
        )
    }
    return (
        <ScalePressable
            accessibilityRole="button"
            {...defined({
                accessibilityLabel: accessibilityLabel ?? title,
                testID,
            })}
            haptic="light"
            pressedScale={0.98}
            onPress={onPress}
            style={[styles.card, surface, style]}
        >
            {content}
        </ScalePressable>
    )
}

const styles = StyleSheet.create({
    card: { borderCurve: 'continuous', overflow: 'hidden' },
})
