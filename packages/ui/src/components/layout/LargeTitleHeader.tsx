import type { ReactNode } from 'react'
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native'
import { defined } from '../../internal/props'
import { YoText } from '../../primitives/YoText'
import { useTheme } from '../../theme/ThemeProvider'

export interface LargeTitleHeaderProps {
    readonly title: string
    /** Small line above the title (e.g. the date, `12월 19일 토요일`). */
    readonly eyebrow?: string
    /** Trailing control (profile or add button). */
    readonly trailing?: ReactNode
    readonly style?: StyleProp<ViewStyle>
    readonly testID?: string
}

/** Fitness "Summary"-style header: eyebrow date and a 34-pt bold title. */
export function LargeTitleHeader({
    title,
    eyebrow,
    trailing,
    style,
    testID,
}: LargeTitleHeaderProps) {
    const theme = useTheme()
    return (
        <View
            {...defined({ testID })}
            style={[
                styles.row,
                {
                    paddingHorizontal: theme.spacing.lg,
                    paddingTop: theme.spacing.sm,
                },
                style,
            ]}
        >
            <View style={styles.texts}>
                {eyebrow === undefined ? null : (
                    <YoText
                        variant="footnote"
                        tone="secondary"
                        weight="600"
                        style={{ textTransform: 'uppercase' }}
                    >
                        {eyebrow}
                    </YoText>
                )}
                <YoText
                    variant="largeTitle"
                    accessibilityRole="header"
                    numberOfLines={1}
                >
                    {title}
                </YoText>
            </View>
            {trailing}
        </View>
    )
}

const styles = StyleSheet.create({
    row: { flexDirection: 'row', alignItems: 'flex-end', gap: 12 },
    texts: { flex: 1 },
})
