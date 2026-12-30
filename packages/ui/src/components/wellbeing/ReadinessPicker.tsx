import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native'
import { defined } from '../../internal/props'
import { YoText } from '../../primitives/YoText'
import { useTheme } from '../../theme/ThemeProvider'
import { SegmentedControl } from '../controls/SegmentedControl'
import { Stepper } from '../controls/Stepper'

/** Matches `@yo/domain`'s `ReadinessLevel`: 1 = good, 2 = so-so, 3 = bad. */
export type ReadinessLevel = 1 | 2 | 3

/** In-progress answers; `null` until the user taps an option. */
export interface ReadinessDraft {
    readonly sleep: ReadinessLevel | null
    readonly fatigue: ReadinessLevel | null
    /** 0–10. */
    readonly pain: number
}

export interface ReadinessQuestionLabels {
    readonly title: string
    /** Option texts for levels 1, 2, 3 (good → bad). */
    readonly options: readonly [string, string, string]
}

export interface ReadinessLabels {
    readonly sleep: ReadinessQuestionLabels
    readonly fatigue: ReadinessQuestionLabels
    readonly pain: { readonly title: string; readonly hint: string }
}

export const DEFAULT_READINESS_LABELS: ReadinessLabels = Object.freeze({
    sleep: {
        title: '수면',
        options: ['잘 잤어요', '보통', '못 잤어요'] as const,
    },
    fatigue: {
        title: '피로',
        options: ['가뿐해요', '보통', '피곤해요'] as const,
    },
    pain: { title: '통증', hint: '0 없음 · 10 극심' },
})

export interface ReadinessPickerProps {
    readonly value: ReadinessDraft
    readonly onChange: (next: ReadinessDraft) => void
    readonly labels?: ReadinessLabels
    /**
     * Colour for the pain number. The pain policy lives in `@yo/coach`; the app passes
     * the traffic-light colour it computes, so no thresholds are duplicated here.
     */
    readonly painColor?: string
    readonly style?: StyleProp<ViewStyle>
    readonly testID?: string
}

const LEVELS: readonly ReadinessLevel[] = [1, 2, 3]

/**
 * The three-tap readiness check (P2): sleep, fatigue (three options each) and pain
 * 0–10. Presentational only — the coach turns the answers into an assessment.
 */
export function ReadinessPicker({
    value,
    onChange,
    labels = DEFAULT_READINESS_LABELS,
    painColor,
    style,
    testID,
}: ReadinessPickerProps) {
    const theme = useTheme()
    const question = (key: 'sleep' | 'fatigue') => {
        const q = labels[key]
        return (
            <View style={{ gap: theme.spacing.sm }}>
                <YoText variant="headline">{q.title}</YoText>
                <SegmentedControl<ReadinessLevel>
                    accessibilityLabel={q.title}
                    segments={LEVELS.map((level) => ({
                        value: level,
                        label: q.options[level - 1] as string,
                    }))}
                    value={value[key]}
                    onChange={(level) => onChange({ ...value, [key]: level })}
                />
            </View>
        )
    }
    return (
        <View
            {...defined({ testID })}
            style={[{ gap: theme.spacing.xl }, style]}
        >
            {question('sleep')}
            {question('fatigue')}
            <View style={{ gap: theme.spacing.sm }}>
                <View style={styles.titleRow}>
                    <YoText variant="headline">{labels.pain.title}</YoText>
                    <YoText variant="footnote" tone="secondary">
                        {labels.pain.hint}
                    </YoText>
                </View>
                <Stepper
                    accessibilityLabel={labels.pain.title}
                    value={value.pain}
                    min={0}
                    max={10}
                    size="large"
                    onChange={(pain) => onChange({ ...value, pain })}
                    {...defined({ valueColor: painColor })}
                    style={styles.center}
                />
            </View>
        </View>
    )
}

const styles = StyleSheet.create({
    titleRow: {
        flexDirection: 'row',
        alignItems: 'baseline',
        justifyContent: 'space-between',
    },
    center: { alignSelf: 'center' },
})
