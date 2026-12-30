import { useTheme } from '@yo/ui'
import { Stack } from 'expo-router'
import { ko } from '../../../src/copy/ko'
import { largeTitleStack } from '../../../src/navigation/stack-options'

/** 리포트 tab stack: report, then a day. */
export default function ReportStack() {
    const theme = useTheme()
    return (
        <Stack screenOptions={largeTitleStack(theme)}>
            <Stack.Screen name="index" options={{ title: ko.tabs.report }} />
            <Stack.Screen
                name="day/[date]"
                options={{
                    title: ko.report.day,
                    headerLargeTitleEnabled: false,
                }}
            />
        </Stack>
    )
}
