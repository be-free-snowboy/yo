import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native'
import { defined } from '../../internal/props'
import { YoText } from '../../primitives/YoText'
import { withAlpha, type WorkoutPhase } from '../../theme/colors'
import { useTheme } from '../../theme/ThemeProvider'

export type PhaseLabels = Readonly<Record<WorkoutPhase, string>>

export const DEFAULT_PHASE_LABELS: PhaseLabels = Object.freeze({
    prepare: '준비',
    work: '운동',
    rest: '휴식',
    paused: '일시정지',
    finished: '완료',
})

export interface PhaseLabelProps {
    readonly phase: WorkoutPhase
    /** Overrides the phase word. */
    readonly label?: string
    readonly labels?: PhaseLabels
    readonly size?: 'regular' | 'large'
    readonly style?: StyleProp<ViewStyle>
    readonly testID?: string
}

/** Colour-coded phase capsule: work green, rest blue, prepare orange. */
export function PhaseLabel({
    phase,
    label,
    labels = DEFAULT_PHASE_LABELS,
    size = 'regular',
    style,
    testID,
}: PhaseLabelProps) {
    const theme = useTheme()
    const color = theme.colors.phase[phase]
    const large = size === 'large'
    return (
        <View
            accessible
            accessibilityRole="text"
            accessibilityLabel={label ?? labels[phase]}
            {...defined({ testID })}
            style={[
                styles.base,
                {
                    backgroundColor: withAlpha(color, 0.2),
                    paddingVertical: large ? 8 : 4,
                    paddingHorizontal: large ? 18 : 12,
                },
                style,
            ]}
        >
            <YoText
                variant={large ? 'title2' : 'subheadline'}
                rounded
                weight="800"
                color={color}
            >
                {label ?? labels[phase]}
            </YoText>
        </View>
    )
}

const styles = StyleSheet.create({
    base: { alignSelf: 'flex-start', borderRadius: 999 },
})
