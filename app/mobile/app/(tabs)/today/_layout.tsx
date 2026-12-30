import { useTheme } from '@yo/ui'
import { Stack } from 'expo-router'
import { ko } from '../../../src/copy/ko'
import { largeTitleStack } from '../../../src/navigation/stack-options'

/** 오늘 tab stack (large title). */
export default function TodayStack() {
    const theme = useTheme()
    return (
        <Stack screenOptions={largeTitleStack(theme)}>
            <Stack.Screen name="index" options={{ title: ko.tabs.today }} />
        </Stack>
    )
}
