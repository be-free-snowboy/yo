import type { Theme } from '@yo/ui'
import type { NativeStackNavigationOptions } from 'expo-router'

/**
 * iOS-native stack chrome on the Fitness black: a large title that collapses into the
 * inline title as the content scrolls, no hairline, back button in the accent colour.
 * Swipe-back is the native stack's own gesture.
 */
export function largeTitleStack(theme: Theme): NativeStackNavigationOptions {
    return {
        headerLargeTitleEnabled: true,
        headerLargeTitleShadowVisible: false,
        headerShadowVisible: false,
        headerStyle: { backgroundColor: theme.colors.background },
        headerLargeTitleStyle: { color: theme.colors.label.primary },
        headerTitleStyle: { color: theme.colors.label.primary },
        headerTintColor: theme.colors.accent,
        headerBackButtonDisplayMode: 'minimal',
        contentStyle: { backgroundColor: theme.colors.background },
    }
}
