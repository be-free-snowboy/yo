import { useTheme } from '@yo/ui'
import { NativeTabs } from 'expo-router/native-tabs'
import { ko } from '../../src/copy/ko'

/** The four tabs (spec): 오늘 · 운동 · 리포트 · 설정, as the platform's native tab bar. */
export default function TabsLayout() {
    const theme = useTheme()
    return (
        <NativeTabs tintColor={theme.colors.ring.achievement.solid}>
            <NativeTabs.Trigger name="today">
                <NativeTabs.Trigger.Label>
                    {ko.tabs.today}
                </NativeTabs.Trigger.Label>
                <NativeTabs.Trigger.Icon sf="circle.circle" md="donut_large" />
            </NativeTabs.Trigger>
            <NativeTabs.Trigger name="exercises">
                <NativeTabs.Trigger.Label>
                    {ko.tabs.exercises}
                </NativeTabs.Trigger.Label>
                <NativeTabs.Trigger.Icon sf="figure.run" md="directions_run" />
            </NativeTabs.Trigger>
            <NativeTabs.Trigger name="report">
                <NativeTabs.Trigger.Label>
                    {ko.tabs.report}
                </NativeTabs.Trigger.Label>
                <NativeTabs.Trigger.Icon sf="chart.bar.fill" md="bar_chart" />
            </NativeTabs.Trigger>
            <NativeTabs.Trigger name="settings">
                <NativeTabs.Trigger.Label>
                    {ko.tabs.settings}
                </NativeTabs.Trigger.Label>
                <NativeTabs.Trigger.Icon sf="gearshape" md="settings" />
            </NativeTabs.Trigger>
        </NativeTabs>
    )
}
