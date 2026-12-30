import { useTheme } from '@yo/ui'
import { DarkTheme, Stack, ThemeProvider } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { Platform } from 'react-native'
import { AppBootstrap } from '../src/composition/AppBootstrap'
import { createMobileContainer } from '../src/composition/create-mobile-container'
import { StartupEffects } from '../src/composition/StartupEffects'

/**
 * Root: the composition root runs once (AppBootstrap), then a native stack holds the
 * tabs and every modal flow — sheets for short questions, full-screen modals for the
 * workout (no swipe-to-dismiss mid-set).
 */
export default function RootLayout() {
    return (
        <AppBootstrap create={createMobileContainer}>
            <StartupEffects />
            <RootStack />
        </AppBootstrap>
    )
}

function RootStack() {
    const theme = useTheme()
    // The iOS form sheet can collapse a scroll view when it has a pinned footer.
    const questionnairePresentation =
        Platform.OS === 'ios' ? 'modal' : 'formSheet'
    const navigationTheme = {
        ...DarkTheme,
        colors: {
            ...DarkTheme.colors,
            background: theme.colors.background,
            card: theme.colors.background,
            primary: theme.colors.accent,
        },
    }
    return (
        <ThemeProvider value={navigationTheme}>
            <StatusBar style="light" />
            <Stack
                screenOptions={{
                    headerShown: false,
                    contentStyle: { backgroundColor: theme.colors.background },
                }}
            >
                <Stack.Screen name="(tabs)" />
                <Stack.Screen
                    name="onboarding"
                    options={{
                        presentation: 'fullScreenModal',
                        gestureEnabled: false,
                    }}
                />
                <Stack.Screen
                    name="readiness"
                    options={{
                        presentation: questionnairePresentation,
                        sheetAllowedDetents: [0.75, 1],
                        sheetGrabberVisible: true,
                    }}
                />
                <Stack.Screen
                    name="workout"
                    options={{
                        presentation: 'fullScreenModal',
                        gestureEnabled: false,
                    }}
                />
                <Stack.Screen
                    name="summary"
                    options={{
                        presentation: 'fullScreenModal',
                        gestureEnabled: false,
                    }}
                />
                <Stack.Screen
                    name="morning-pain"
                    options={{
                        presentation: questionnairePresentation,
                        sheetAllowedDetents: [0.6, 1],
                        sheetGrabberVisible: true,
                    }}
                />
                <Stack.Screen
                    name="review"
                    options={{ presentation: 'modal' }}
                />
                <Stack.Screen
                    name="exercise-new"
                    options={{ presentation: 'modal' }}
                />
                <Stack.Screen
                    name="enrollment/[exerciseId]"
                    options={{ presentation: 'fullScreenModal' }}
                />
            </Stack>
        </ThemeProvider>
    )
}
