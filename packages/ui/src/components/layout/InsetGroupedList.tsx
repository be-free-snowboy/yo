import { Children, Fragment, isValidElement, type ReactNode } from 'react'
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native'
import { defined } from '../../internal/props'
import { YoText } from '../../primitives/YoText'
import { useTheme } from '../../theme/ThemeProvider'

export interface InsetGroupedListProps {
    /** Small caps header above the group (iOS section header). */
    readonly header?: string
    /** Explanatory footnote under the group. */
    readonly footer?: string
    /** `ListRow`s. Hairline separators are inserted between them. */
    readonly children: ReactNode
    /** Left inset of separators; matches a row with a leading icon by default. */
    readonly separatorInset?: number
    readonly style?: StyleProp<ViewStyle>
    readonly testID?: string
}

/** iOS Settings-style inset grouped section. */
export function InsetGroupedList({
    header,
    footer,
    children,
    separatorInset,
    style,
    testID,
}: InsetGroupedListProps) {
    const theme = useTheme()
    const rows = Children.toArray(children).filter(isValidElement)
    const inset = separatorInset ?? theme.spacing.lg
    return (
        <View
            {...defined({ testID })}
            style={[{ gap: theme.spacing.sm - 2 }, style]}
        >
            {header === undefined ? null : (
                <YoText
                    variant="footnote"
                    tone="secondary"
                    accessibilityRole="header"
                    style={{
                        paddingHorizontal: theme.spacing.lg,
                        textTransform: 'uppercase',
                    }}
                >
                    {header}
                </YoText>
            )}
            <View
                style={[
                    styles.group,
                    {
                        backgroundColor: theme.colors.surface,
                        borderRadius: theme.radii.md,
                    },
                ]}
            >
                {rows.map((row, index) => (
                    <Fragment key={row.key ?? index}>
                        {index === 0 ? null : (
                            <View
                                style={{
                                    height: StyleSheet.hairlineWidth,
                                    marginLeft: inset,
                                    backgroundColor: theme.colors.separator,
                                }}
                            />
                        )}
                        {row}
                    </Fragment>
                ))}
            </View>
            {footer === undefined ? null : (
                <YoText
                    variant="footnote"
                    tone="secondary"
                    style={{ paddingHorizontal: theme.spacing.lg }}
                >
                    {footer}
                </YoText>
            )}
        </View>
    )
}

/** Alias: a "section" in iOS terms. */
export const Section = InsetGroupedList

const styles = StyleSheet.create({
    group: { overflow: 'hidden', borderCurve: 'continuous' },
})
