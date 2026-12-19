import { useTheme } from '@yo/ui'
import type { ReactNode } from 'react'
import {
    RefreshControl,
    ScrollView,
    StyleSheet,
    View,
    type StyleProp,
    type ViewStyle,
} from 'react-native'
import { defined } from '../presentation/defined'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

export interface ScreenProps {
    readonly children: ReactNode
    /** Pinned under the scroll view (primary actions within thumb reach). */
    readonly footer?: ReactNode
    readonly onRefresh?: () => void
    readonly refreshing?: boolean
    readonly contentStyle?: StyleProp<ViewStyle>
    readonly testID?: string
}

/**
 * A scrolling screen on the black Fitness background. On iOS the native stack's large
 * title collapses with this scroll view (`contentInsetAdjustmentBehavior`).
 */
export function Screen({
    children,
    footer,
    onRefresh,
    refreshing = false,
    contentStyle,
    testID,
}: ScreenProps) {
    const theme = useTheme()
    const insets = useSafeAreaInsets()
    return (
        <View
            style={[styles.fill, { backgroundColor: theme.colors.background }]}
        >
            <ScrollView
                {...defined({ testID })}
                contentInsetAdjustmentBehavior="automatic"
                keyboardShouldPersistTaps="handled"
                {...(onRefresh
                    ? {
                          refreshControl: (
                              <RefreshControl
                                  refreshing={refreshing}
                                  onRefresh={onRefresh}
                                  tintColor={theme.colors.label.secondary}
                              />
                          ),
                      }
                    : {})}
                contentContainerStyle={[
                    {
                        padding: theme.spacing.lg,
                        gap: theme.spacing.xl,
                        paddingBottom: footer
                            ? theme.spacing.lg
                            : insets.bottom + theme.spacing.xxl,
                    },
                    contentStyle,
                ]}
            >
                {children}
            </ScrollView>
            {footer ? (
                <View
                    style={{
                        paddingHorizontal: theme.spacing.lg,
                        paddingTop: theme.spacing.md,
                        paddingBottom: Math.max(
                            insets.bottom,
                            theme.spacing.lg
                        ),
                        gap: theme.spacing.sm,
                        backgroundColor: theme.colors.background,
                    }}
                >
                    {footer}
                </View>
            ) : null}
        </View>
    )
}

const styles = StyleSheet.create({ fill: { flex: 1 } })
