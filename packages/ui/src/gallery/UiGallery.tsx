import { useState, type ReactNode } from 'react'
import {
    ScrollView,
    StyleSheet,
    View,
    type StyleProp,
    type ViewStyle,
} from 'react-native'
import {
    ActivityRing,
    ActivityRings,
    BigCounter,
    Button,
    CalendarMonth,
    Card,
    CircularTimer,
    EmptyState,
    IconButton,
    InsetGroupedList,
    LargeTitleHeader,
    ListRow,
    MiniRings,
    ModalCard,
    PhaseLabel,
    PillBadge,
    ProgressBar,
    ReadinessPicker,
    RepAdjuster,
    SegmentedControl,
    SetProgress,
    StatTile,
    StatusBanner,
    Stepper,
    Toggle,
    TrafficLight,
    TrendChart,
    WeekStrip,
    type ReadinessDraft,
    type TimerPhase,
} from '../components'
import { systemClock, type Clock } from '../primitives/useCountdownNow'
import { YoText } from '../primitives/YoText'
import { useTheme } from '../theme/ThemeProvider'

export interface UiGalleryProps {
    /** Clock for the timer demo (tests pass a fixed one). */
    readonly clock?: Clock
    /** ISO date treated as today in calendar demos. */
    readonly today?: string
    readonly style?: StyleProp<ViewStyle>
}

function GallerySection({
    title,
    children,
}: {
    readonly title: string
    readonly children: ReactNode
}) {
    const theme = useTheme()
    return (
        <View style={{ gap: theme.spacing.md }}>
            <YoText variant="title2" accessibilityRole="header">
                {title}
            </YoText>
            {children}
        </View>
    )
}

const SAMPLE_DAYS = {
    '2026-12-01': { rings: { volume: 1, achievement: 0.9, consistency: 1 } },
    '2026-12-03': { rings: { volume: 0.6, achievement: 1, consistency: 1 } },
    '2026-12-05': {
        rings: { volume: 1.4, achievement: 1, consistency: 1 },
        extra: true,
    },
    '2026-12-08': {
        rings: { volume: 0.3, achievement: 0.5, consistency: 0.5 },
    },
    '2026-12-10': { rings: { volume: 1, achievement: 1, consistency: 1 } },
    '2026-12-15': {
        rings: { volume: 0.8, achievement: 0.95, consistency: 0.7 },
    },
    '2026-12-17': {
        rings: { volume: 2.1, achievement: 1, consistency: 1 },
        extra: true,
    },
} as const

const TIMER_MS = 30_000

/** Demo handler for controls whose action is irrelevant in the gallery. */
const noop = (): void => {}

/**
 * Every `@yo/ui` component with sample props. The app mounts it on a dev-only route to
 * review the design system on a device; tests render it as a smoke test.
 */
export function UiGallery({
    clock = systemClock,
    today = '2026-12-19',
    style,
}: UiGalleryProps) {
    const theme = useTheme()
    const [reps, setReps] = useState(8)
    const [segment, setSegment] = useState<'week' | 'month'>('week')
    const [rest, setRest] = useState(30)
    const [voice, setVoice] = useState(true)
    const [selected, setSelected] = useState(today)
    const [readiness, setReadiness] = useState<ReadinessDraft>({
        sleep: null,
        fatigue: null,
        pain: 0,
    })
    const [timerPhase, setTimerPhase] = useState<TimerPhase>('work')
    const [endsAt, setEndsAt] = useState(() => clock() + TIMER_MS)
    const [pausedLeft, setPausedLeft] = useState<number | null>(null)

    const togglePause = () => {
        if (pausedLeft === null) {
            setPausedLeft(Math.max(0, endsAt - clock()))
        } else {
            setEndsAt(clock() + pausedLeft)
            setPausedLeft(null)
        }
    }
    const skip = () => {
        setTimerPhase((p) =>
            p === 'work' ? 'rest' : p === 'rest' ? 'prepare' : 'work'
        )
        setEndsAt(clock() + TIMER_MS)
        setPausedLeft(null)
    }

    return (
        <ScrollView
            style={[{ backgroundColor: theme.colors.background }, style]}
            contentContainerStyle={{
                padding: theme.spacing.lg,
                gap: theme.spacing.xxxl,
            }}
            testID="ui-gallery"
        >
            <LargeTitleHeader
                eyebrow="12월 19일 토요일"
                title="요약"
                trailing={
                    <IconButton
                        icon="person"
                        accessibilityLabel="프로필"
                        onPress={noop}
                    />
                }
                style={{ paddingHorizontal: 0 }}
            />

            <GallerySection title="Rings">
                <Card title="활동">
                    <View style={styles.row}>
                        <ActivityRings
                            values={{
                                volume: 0.82,
                                achievement: 1,
                                consistency: 0.6,
                            }}
                            size={150}
                        />
                        <View style={{ gap: 8 }}>
                            <ActivityRing
                                progress={1.35}
                                kind="volume"
                                size={64}
                                accessibilityLabel="볼륨"
                            />
                            <MiniRings
                                values={{
                                    volume: 0.5,
                                    achievement: 0.7,
                                    consistency: 1,
                                }}
                            />
                        </View>
                    </View>
                </Card>
            </GallerySection>

            <GallerySection title="Timer">
                <View style={{ height: 360 }}>
                    <CircularTimer
                        phase={timerPhase}
                        endsAt={endsAt}
                        durationMs={TIMER_MS}
                        clock={clock}
                        {...(pausedLeft === null
                            ? {}
                            : { paused: { remainingMs: pausedLeft } })}
                        title="플랭크"
                        caption="세트 2/3"
                        size={320}
                        onLongPress={togglePause}
                        onDoubleLongPress={skip}
                        testID="gallery-timer"
                    />
                </View>
                <Button
                    title="타이머 다시 시작"
                    variant="gray"
                    onPress={() => {
                        setEndsAt(clock() + TIMER_MS)
                        setPausedLeft(null)
                    }}
                />
            </GallerySection>

            <GallerySection title="Counter">
                <StatusBanner message="인식 중" tone="info" />
                <StatusBanner
                    message="몸이 화면 밖"
                    tone="warning"
                    icon="person"
                />
                <StatusBanner
                    message="속도 부족"
                    tone="danger"
                    icon="speed"
                    size="regular"
                />
                <View style={styles.row}>
                    <PhaseLabel phase="work" size="large" />
                    <PhaseLabel phase="rest" />
                    <PhaseLabel phase="prepare" />
                </View>
                <SetProgress current={2} total={3} />
                <RepAdjuster
                    onAdjust={(d) => setReps((r) => Math.max(0, r + d))}
                    canDecrement={reps > 0}
                >
                    <BigCounter value={reps} target={12} size={140} />
                </RepAdjuster>
            </GallerySection>

            <GallerySection title="Controls">
                <View style={styles.row}>
                    <Button title="운동 시작" onPress={noop} size="large" />
                    <Button title="Tinted" variant="tinted" onPress={noop} />
                </View>
                <View style={styles.row}>
                    <Button
                        title="Gray"
                        variant="gray"
                        onPress={noop}
                        size="small"
                    />
                    <Button title="Plain" variant="plain" onPress={noop} />
                    <Button title="저장 중" loading onPress={noop} />
                    <Button title="Disabled" disabled onPress={noop} />
                </View>
                <Button
                    title="5분만 하기"
                    icon="play"
                    fullWidth
                    size="large"
                    tint={theme.colors.ring.consistency.solid}
                    onPress={noop}
                />
                <SegmentedControl
                    accessibilityLabel="기간"
                    segments={[
                        { value: 'week', label: '주' },
                        { value: 'month', label: '월' },
                    ]}
                    value={segment}
                    onChange={setSegment}
                />
                <Stepper
                    accessibilityLabel="휴식"
                    value={rest}
                    min={10}
                    max={180}
                    step={10}
                    format={(v) => `${v}초`}
                    onChange={setRest}
                />
                <View style={styles.row}>
                    <Toggle
                        value={voice}
                        onValueChange={setVoice}
                        accessibilityLabel="음성 안내"
                    />
                    <PillBadge label="AI 제안" tone="info" />
                    <PillBadge
                        label="계획 외"
                        icon="star"
                        color={theme.colors.system.yellow}
                        variant="filled"
                    />
                </View>
            </GallerySection>

            <GallerySection title="Lists">
                <InsetGroupedList
                    header="운동"
                    footer="설정은 다음 주 계획부터 적용돼요."
                >
                    <ListRow
                        title="운동 요일"
                        value="월 · 수 · 금"
                        icon={{
                            name: 'figure',
                            color: theme.colors.system.green,
                        }}
                        onPress={noop}
                    />
                    <ListRow
                        title="음성 안내"
                        switchValue={voice}
                        onSwitchChange={setVoice}
                    />
                    <ListRow
                        title="스텝업"
                        subtitle="3세트 × 12회"
                        accessory="checkmark"
                    />
                    <ListRow
                        title="모든 기록 지우기"
                        destructive
                        onPress={noop}
                        accessory="none"
                    />
                </InsetGroupedList>
            </GallerySection>

            <GallerySection title="Report">
                <View style={styles.row}>
                    <StatTile
                        label="볼륨"
                        value={42}
                        unit="세트"
                        tint={theme.colors.ring.volume.solid}
                        delta={3}
                    />
                    <StatTile
                        label="통증"
                        value={2}
                        delta={1}
                        polarity="lowerIsBetter"
                    />
                </View>
                <ProgressBar
                    progress={0.66}
                    accessibilityLabel="이번 주 진행"
                />
                <TrendChart
                    values={[18, 20, 19, 23, 24, 27]}
                    trend={{ slope: 1.6, intercept: 17.8 }}
                    goalChanges={[3]}
                    accessibilityLabel="6주 볼륨, 상승 추세"
                    width={320}
                />
                <TrafficLight
                    light="green"
                    label="계속 진행"
                    description="통증이 없고 다음 날도 괜찮아요"
                />
                <TrafficLight light="yellow" label="유지" />
                <TrafficLight
                    light="red"
                    label="중단"
                    description="전문가와 상담해 보세요"
                />
                <WeekStrip
                    weekOf={today}
                    weekStartsOn="mon"
                    days={SAMPLE_DAYS}
                    today={today}
                    selectedDate={selected}
                    onSelectDate={setSelected}
                />
                <CalendarMonth
                    month={today.slice(0, 7)}
                    weekStartsOn="mon"
                    days={SAMPLE_DAYS}
                    today={today}
                    selectedDate={selected}
                    onSelectDate={setSelected}
                    weekSummaries={{
                        '2026-11-30': {
                            rings: {
                                volume: 0.9,
                                achievement: 1,
                                consistency: 1,
                            },
                            changedGoals: 2,
                        },
                        '2026-12-07': {
                            rings: {
                                volume: 0.5,
                                achievement: 0.8,
                                consistency: 0.5,
                            },
                        },
                    }}
                />
            </GallerySection>

            <GallerySection title="Readiness">
                <ReadinessPicker value={readiness} onChange={setReadiness} />
            </GallerySection>

            <GallerySection title="Containers">
                <ModalCard
                    title="이번 주 리뷰"
                    onClose={noop}
                    footer={
                        <Button
                            title="계획 수락"
                            fullWidth
                            size="large"
                            onPress={noop}
                        />
                    }
                >
                    <YoText variant="body" tone="secondary">
                        스텝업 12회 → 13회: 3세트 모두 여유 있게 달성
                    </YoText>
                </ModalCard>
                <EmptyState
                    icon="figure"
                    title="아직 기록이 없어요"
                    message="첫 운동을 시작해 보세요."
                    actionLabel="운동 시작"
                    onAction={noop}
                />
            </GallerySection>
        </ScrollView>
    )
}

const styles = StyleSheet.create({
    row: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        flexWrap: 'wrap',
    },
})
