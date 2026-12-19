import { YoText } from '@yo/ui'
import type { ReactNode } from 'react'
import { StyleSheet, View } from 'react-native'

/** A Fitness-style section heading ("이번 주", "오늘 할 운동") with an optional trailing control. */
export function SectionTitle({
    title,
    trailing,
}: {
    readonly title: string
    readonly trailing?: ReactNode
}) {
    return (
        <View style={styles.row}>
            <YoText variant="title2" accessibilityRole="header">
                {title}
            </YoText>
            {trailing}
        </View>
    )
}

const styles = StyleSheet.create({
    row: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
    },
})
