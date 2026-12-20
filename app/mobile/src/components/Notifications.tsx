import {
    Card,
    Icon,
    IconButton,
    YoText,
    useMotion,
    useTheme,
    type IconName,
    type Tone,
} from '@yo/ui'
import { useFocusEffect } from 'expo-router'
import {
    createContext,
    useCallback,
    useContext,
    useEffect,
    useRef,
    useState,
    type ReactNode,
} from 'react'
import { AccessibilityInfo, Platform, StyleSheet, View } from 'react-native'
import Animated, {
    Easing,
    useAnimatedStyle,
    useSharedValue,
    withTiming,
} from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { FullWindowOverlay } from 'react-native-screens'
import { scheduleOnRN } from 'react-native-worklets'
import { defined } from '../presentation/defined'
import { ko } from '../copy/ko'

const DISPLAY_MS = 4500

export interface NotificationContent {
    readonly message: string
    readonly tone: Tone
    readonly detail?: string
}

type ShowNotification = (
    content: NotificationContent,
    lifetime?: 'timed' | 'while-focused'
) => () => void

const NotificationContext = createContext<ShowNotification | null>(null)

interface Notice extends NotificationContent {
    readonly id: number
    readonly timed: boolean
}

const ICONS: Record<Tone, IconName> = {
    neutral: 'exclamation',
    info: 'exclamation',
    success: 'check',
    warning: 'exclamation',
    danger: 'exclamation',
}

export function useNotification() {
    const show = useContext(NotificationContext)
    if (!show)
        throw new Error('useNotification requires a NotificationProvider')
    return show
}

/** Present a live status for the focused screen until that status changes. */
export function useScreenNotification(content?: NotificationContent) {
    const show = useNotification()
    const { message, tone, detail } = content ?? {}
    useFocusEffect(
        useCallback(() => {
            if (!message || !tone) return undefined
            return show(
                { message, tone, ...defined({ detail }) },
                'while-focused'
            )
        }, [detail, message, show, tone])
    )
}

/** Timed feedback can interrupt live status. Both are shown by this one host. */
export function NotificationProvider({ children }: { children: ReactNode }) {
    const [timed, setTimed] = useState<Notice>()
    const [focused, setFocused] = useState<Notice>()
    const nextId = useRef(0)
    const dismiss = useCallback((id: number) => {
        setTimed((current) => (current?.id === id ? undefined : current))
        setFocused((current) => (current?.id === id ? undefined : current))
    }, [])
    const show = useCallback<ShowNotification>(
        (content, lifetime = 'timed') => {
            const notice = {
                ...content,
                id: ++nextId.current,
                timed: lifetime === 'timed',
            }
            if (notice.timed) setTimed(notice)
            else setFocused(notice)
            return () => dismiss(notice.id)
        },
        [dismiss]
    )

    return (
        <NotificationContext.Provider value={show}>
            <View style={styles.root}>
                {children}
                <NotificationHost
                    selected={timed ?? focused}
                    dismiss={dismiss}
                />
            </View>
        </NotificationContext.Provider>
    )
}

function NotificationHost({
    selected,
    dismiss,
}: {
    selected: Notice | undefined
    dismiss: (id: number) => void
}) {
    const [displayed, setDisplayed] = useState<Notice>()
    useEffect(() => {
        if (!displayed && selected) setDisplayed(selected)
    }, [displayed, selected])
    const remove = useCallback((id: number) => {
        setDisplayed((current) => (current?.id === id ? undefined : current))
    }, [])

    return displayed ? (
        <NotificationOverlay
            notice={displayed}
            dismissing={displayed.id !== selected?.id}
            dismiss={dismiss}
            remove={remove}
        />
    ) : null
}

function NotificationOverlay({
    notice,
    dismissing,
    dismiss,
    remove,
}: {
    notice: Notice
    dismissing: boolean
    dismiss: (id: number) => void
    remove: (id: number) => void
}) {
    const theme = useTheme()
    const insets = useSafeAreaInsets()
    const motion = useMotion()
    const { id, message, detail, tone, timed } = notice
    const progress = useSharedValue(motion.reduced ? 1 : 0)
    const slide = motion.reduced ? 0 : theme.spacing.sm
    const animation = useAnimatedStyle(() => ({
        opacity: progress.value,
        transform: [{ translateY: (progress.value - 1) * slide }],
    }))

    useEffect(() => {
        if (!dismissing) {
            progress.value = motion.timing(1, 'fast')
        } else if (motion.reduced) {
            remove(id)
        } else {
            progress.value = withTiming(
                0,
                {
                    duration: theme.motion.durations.fast,
                    easing: Easing.out(Easing.cubic),
                },
                (finished) => {
                    if (finished) scheduleOnRN(remove, id)
                }
            )
        }
    }, [id, dismissing, motion, progress, remove, theme.motion.durations.fast])

    useEffect(() => {
        if (dismissing) return
        if (Platform.OS === 'ios') {
            AccessibilityInfo.announceForAccessibilityWithOptions(
                [message, detail].filter(Boolean).join('. '),
                { queue: true }
            )
        }
        if (!timed) return
        let active = true
        let timer: ReturnType<typeof setTimeout> | undefined
        const schedule = (duration: number) => {
            if (active) timer = setTimeout(() => dismiss(id), duration)
        }
        if (Platform.OS === 'android') {
            void AccessibilityInfo.getRecommendedTimeoutMillis(DISPLAY_MS).then(
                schedule,
                () => schedule(DISPLAY_MS)
            )
        } else {
            schedule(DISPLAY_MS)
        }
        return () => {
            active = false
            clearTimeout(timer)
        }
    }, [id, message, detail, timed, dismissing, dismiss])

    const gutter = theme.spacing.lg
    const viewport = (
        <View
            testID="notification.viewport"
            pointerEvents="box-none"
            style={[
                styles.viewport,
                {
                    // Leave the navigation controls above the notification tappable.
                    top: insets.top + theme.touch.minTarget + gutter,
                    left: insets.left + gutter,
                    right: insets.right + gutter,
                    bottom: insets.bottom + gutter,
                },
            ]}
        >
            <Animated.View
                testID="notification"
                pointerEvents={dismissing ? 'none' : 'auto'}
                accessibilityElementsHidden={dismissing}
                importantForAccessibility={
                    dismissing ? 'no-hide-descendants' : 'auto'
                }
                style={[styles.notice, animation]}
            >
                <Card
                    padding={theme.spacing.md}
                    style={[
                        styles.card,
                        {
                            backgroundColor: theme.colors.elevated,
                            borderColor: theme.colors.separator,
                        },
                    ]}
                >
                    <Icon
                        name={ICONS[tone]}
                        size={20}
                        color={theme.colors.tone[tone]}
                    />
                    <View
                        style={styles.message}
                        testID="notification.content"
                        accessibilityLiveRegion="polite"
                    >
                        <YoText variant="subheadline" numberOfLines={3}>
                            {message}
                        </YoText>
                        {detail ? (
                            <YoText
                                variant="caption"
                                tone="secondary"
                                numberOfLines={2}
                            >
                                {detail}
                            </YoText>
                        ) : null}
                    </View>
                    <IconButton
                        icon="close"
                        variant="plain"
                        tint={theme.colors.label.secondary}
                        accessibilityLabel={ko.notification.dismiss}
                        onPress={() => dismiss(id)}
                    />
                </Card>
            </Animated.View>
        </View>
    )

    return Platform.OS === 'ios' ? (
        <FullWindowOverlay unstable_accessibilityContainerViewIsModal={false}>
            {viewport}
        </FullWindowOverlay>
    ) : (
        viewport
    )
}

const styles = StyleSheet.create({
    root: { flex: 1 },
    viewport: { position: 'absolute', zIndex: 1, alignItems: 'center' },
    notice: {
        width: '100%',
        maxWidth: 480,
        maxHeight: '100%',
        overflow: 'hidden',
    },
    card: {
        flexDirection: 'row',
        alignItems: 'center',
        flexShrink: 1,
        borderWidth: StyleSheet.hairlineWidth,
    },
    message: { flex: 1, minWidth: 0 },
})
