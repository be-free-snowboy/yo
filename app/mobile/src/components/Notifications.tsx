import { Card, Icon, IconButton, YoText, useMotion, useTheme } from '@yo/ui'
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
import { ko } from '../copy/ko'

const DISPLAY_MS = 4500
const NotificationContext = createContext<((message: string) => void) | null>(
    null
)

interface Notice {
    readonly id: number
    readonly message: string
    readonly dismissing: boolean
}

export function useNotification() {
    const show = useContext(NotificationContext)
    if (!show)
        throw new Error('useNotification requires a NotificationProvider')
    return show
}

/** One transient confirmation at window level. A newer confirmation supersedes it. */
export function NotificationProvider({ children }: { children: ReactNode }) {
    const [notice, setNotice] = useState<Notice>()
    const nextId = useRef(0)
    const show = useCallback((message: string) => {
        setNotice({ id: ++nextId.current, message, dismissing: false })
    }, [])
    const dismiss = useCallback((id: number) => {
        setNotice((current) =>
            current?.id === id && !current.dismissing
                ? { ...current, dismissing: true }
                : current
        )
    }, [])
    const remove = useCallback((id: number) => {
        setNotice((current) =>
            current?.id === id && current.dismissing ? undefined : current
        )
    }, [])

    return (
        <NotificationContext.Provider value={show}>
            <View style={styles.root}>
                {children}
                {notice ? (
                    <NotificationOverlay
                        notice={notice}
                        dismiss={dismiss}
                        remove={remove}
                    />
                ) : null}
            </View>
        </NotificationContext.Provider>
    )
}

function NotificationOverlay({
    notice,
    dismiss,
    remove,
}: {
    notice: Notice
    dismiss: (id: number) => void
    remove: (id: number) => void
}) {
    const theme = useTheme()
    const insets = useSafeAreaInsets()
    const motion = useMotion()
    const { id, message, dismissing } = notice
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
            if (Platform.OS === 'ios') {
                AccessibilityInfo.announceForAccessibilityWithOptions(message, {
                    queue: true,
                })
            }
            schedule(DISPLAY_MS)
        }
        return () => {
            active = false
            clearTimeout(timer)
        }
    }, [id, message, dismissing, dismiss])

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
                        name="check"
                        size={20}
                        color={theme.colors.tone.success}
                    />
                    <YoText
                        variant="subheadline"
                        numberOfLines={3}
                        accessibilityLiveRegion="polite"
                        style={styles.message}
                    >
                        {message}
                    </YoText>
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
    notice: { width: '100%', maxWidth: 480, maxHeight: '100%' },
    card: {
        flexDirection: 'row',
        alignItems: 'center',
        flexShrink: 1,
        borderWidth: StyleSheet.hairlineWidth,
    },
    message: { flex: 1, minWidth: 0 },
})
