import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native'
import { Icon, type IconName } from '../../icons/Icon'
import { defined } from '../../internal/props'
import { YoText } from '../../primitives/YoText'
import { useTheme } from '../../theme/ThemeProvider'
import { Button } from '../controls/Button'

export interface EmptyStateProps {
    readonly title: string
    readonly message?: string
    readonly icon?: IconName
    readonly actionLabel?: string
    readonly onAction?: () => void
    readonly style?: StyleProp<ViewStyle>
    readonly testID?: string
}

/** Centered empty state with an optional single call to action. */
export function EmptyState({
    title,
    message,
    icon,
    actionLabel,
    onAction,
    style,
    testID,
}: EmptyStateProps) {
    const theme = useTheme()
    return (
        <View
            {...defined({ testID })}
            style={[
                styles.root,
                { gap: theme.spacing.md, padding: theme.spacing.xxxl },
                style,
            ]}
        >
            {icon === undefined ? null : (
                <Icon
                    name={icon}
                    size={48}
                    color={theme.colors.label.tertiary}
                />
            )}
            <YoText variant="title3" align="center" accessibilityRole="header">
                {title}
            </YoText>
            {message === undefined ? null : (
                <YoText variant="subheadline" tone="secondary" align="center">
                    {message}
                </YoText>
            )}
            {actionLabel === undefined || onAction === undefined ? null : (
                <Button
                    title={actionLabel}
                    onPress={onAction}
                    variant="tinted"
                />
            )}
        </View>
    )
}

const styles = StyleSheet.create({
    root: { alignItems: 'center', justifyContent: 'center' },
})
