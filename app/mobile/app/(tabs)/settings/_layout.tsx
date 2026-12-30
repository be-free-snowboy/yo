import { useTheme } from '@yo/ui'
import { Stack } from 'expo-router'
import { ko } from '../../../src/copy/ko'
import { largeTitleStack } from '../../../src/navigation/stack-options'

/** 설정 tab stack: settings, AI, backup, action plans. */
export default function SettingsStack() {
    const theme = useTheme()
    return (
        <Stack screenOptions={largeTitleStack(theme)}>
            <Stack.Screen name="index" options={{ title: ko.tabs.settings }} />
            <Stack.Screen name="ai" options={{ title: ko.ai.title }} />
            <Stack.Screen name="backup" options={{ title: ko.backup.title }} />
            <Stack.Screen
                name="action-plans"
                options={{ title: ko.actionPlans.title }}
            />
        </Stack>
    )
}
