import {
    ActivityRings,
    Card,
    StatTile,
    useTheme,
    type RingValues,
} from '@yo/ui'
import { StyleSheet, View } from 'react-native'
import { ko } from '../copy/ko'
import { percent } from '../presentation/format'

export interface RingSummaryProps {
    readonly title: string
    readonly values: RingValues
    readonly testID?: string
}

/**
 * The Fitness summary tile: the three rings beside their percentages in ring colours
 * (운동량 red, 목표 달성 green, 꾸준함 blue; spec "링 정의").
 */
export function RingSummary({ title, values, testID }: RingSummaryProps) {
    const theme = useTheme()
    const tiles = [
        { key: 'volume', value: values.volume },
        { key: 'achievement', value: values.achievement },
        { key: 'consistency', value: values.consistency },
    ] as const
    return (
        <Card title={title} {...(testID !== undefined ? { testID } : {})}>
            <View style={[styles.row, { gap: theme.spacing.lg }]}>
                <ActivityRings values={values} size={132} labels={ko.rings} />
                <View style={[styles.stats, { gap: theme.spacing.sm }]}>
                    {tiles.map((tile) => (
                        <StatTile
                            key={tile.key}
                            label={ko.rings[tile.key]}
                            value={percent(tile.value)}
                            tint={theme.colors.ring[tile.key].solid}
                        />
                    ))}
                </View>
            </View>
        </Card>
    )
}

const styles = StyleSheet.create({
    row: { flexDirection: 'row', alignItems: 'center' },
    stats: { flex: 1 },
})
