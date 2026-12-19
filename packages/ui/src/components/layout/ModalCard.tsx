import type { ReactNode } from 'react'
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native'
import { defined } from '../../internal/props'
import { YoText } from '../../primitives/YoText'
import { useTheme } from '../../theme/ThemeProvider'
import { IconButton } from '../controls/IconButton'

export interface ModalCardProps {
    readonly children: ReactNode
    readonly title?: string
    /** Shows a close button in the corner. */
    readonly onClose?: () => void
    readonly closeLabel?: string
    /** Bottom area for the primary action(s). */
    readonly footer?: ReactNode
    /** Grabber bar, as on a native sheet. Default true. */
    readonly grabber?: boolean
    /**
     * Trap VoiceOver inside the card. Leave off when the router presents the card in a
     * native sheet (which is already modal) or when it is shown inline.
     */
    readonly trapsAccessibility?: boolean
    readonly style?: StyleProp<ViewStyle>
    readonly testID?: string
}

/**
 * Sheet-styled container (grabber, title, close, footer). Presentation itself is the
 * router's job (`presentation: 'formSheet'`); this is the content chrome.
 */
export function ModalCard({
    children,
    title,
    onClose,
    closeLabel = '닫기',
    footer,
    grabber = true,
    trapsAccessibility = false,
    style,
    testID,
}: ModalCardProps) {
    const theme = useTheme()
    return (
        <View
            accessibilityViewIsModal={trapsAccessibility}
            {...defined({ testID })}
            style={[
                styles.sheet,
                {
                    backgroundColor: theme.colors.surface,
                    borderTopLeftRadius: theme.radii.sheet,
                    borderTopRightRadius: theme.radii.sheet,
                    padding: theme.spacing.lg,
                    gap: theme.spacing.lg,
                },
                style,
            ]}
        >
            {grabber ? (
                <View
                    style={[
                        styles.grabber,
                        { backgroundColor: theme.colors.label.tertiary },
                    ]}
                />
            ) : null}
            {title === undefined && onClose === undefined ? null : (
                <View style={styles.header}>
                    <YoText
                        variant="title3"
                        accessibilityRole="header"
                        style={styles.title}
                    >
                        {title ?? ''}
                    </YoText>
                    {onClose === undefined ? null : (
                        <IconButton
                            icon="close"
                            size="small"
                            accessibilityLabel={closeLabel}
                            onPress={onClose}
                        />
                    )}
                </View>
            )}
            <View style={styles.body}>{children}</View>
            {footer === undefined ? null : (
                <View style={{ gap: theme.spacing.sm }}>{footer}</View>
            )}
        </View>
    )
}

const styles = StyleSheet.create({
    sheet: { borderCurve: 'continuous' },
    grabber: {
        alignSelf: 'center',
        width: 36,
        height: 5,
        borderRadius: 2.5,
        marginTop: -8,
    },
    header: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    title: { flex: 1 },
    body: { gap: 12 },
})
