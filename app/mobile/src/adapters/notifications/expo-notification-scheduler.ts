import type { LocalNotification, NotificationScheduler } from '@yo/application'
import { PHASE_END_ID_PREFIX } from '@yo/coach'
import {
    AndroidImportance,
    SchedulableTriggerInputTypes,
    cancelScheduledNotificationAsync,
    getAllScheduledNotificationsAsync,
    getPermissionsAsync,
    requestPermissionsAsync,
    scheduleNotificationAsync,
    setNotificationChannelAsync,
    setNotificationHandler,
} from 'expo-notifications'
import { Platform } from 'react-native'
import { NotificationChannels } from './notification-channels'

/**
 * Local notifications over expo-notifications: set-end alerts (the workout keeps
 * sounding when the app is killed, §4) and action-plan reminders (§5).
 *
 * - Ids are the application's own, so `cancelByPrefix` cancels a whole group
 *   (`yo.phase-end…`, `yo.action-plan…`) without touching the others.
 * - Permission is asked once, the first time something is scheduled; a refusal means
 *   the notifications are skipped (voice cues still run while the app lives).
 * - In the foreground, set-end alerts are not shown: the voice cue already says it.
 */
export class ExpoNotificationScheduler implements NotificationScheduler {
    private permission: Promise<boolean> | undefined
    private channels: Promise<void> | undefined

    /** Foreground presentation; call once at start-up. */
    static configureForeground(): void {
        setNotificationHandler({
            handleNotification: async (notification) => {
                const id = notification.request.identifier
                const show = !id.startsWith(PHASE_END_ID_PREFIX)
                return {
                    shouldShowBanner: show,
                    shouldShowList: show,
                    shouldPlaySound: show,
                    shouldSetBadge: false,
                }
            },
        })
    }

    async schedule(notifications: readonly LocalNotification[]): Promise<void> {
        if (notifications.length === 0 || !(await this.allowed())) return
        await this.ensureChannels()
        for (const n of notifications) {
            const channelId = n.id.startsWith(PHASE_END_ID_PREFIX)
                ? NotificationChannels.workout.id
                : NotificationChannels.reminders.id
            await scheduleNotificationAsync({
                identifier: n.id,
                content: { title: n.title, body: n.body, sound: true },
                trigger: {
                    type: SchedulableTriggerInputTypes.DATE,
                    date: n.at,
                    channelId,
                },
            })
        }
    }

    async cancelByPrefix(prefix: string): Promise<void> {
        const pending = await getAllScheduledNotificationsAsync()
        await Promise.all(
            pending
                .map((request) => request.identifier)
                .filter((id) => id.startsWith(prefix))
                .map((id) => cancelScheduledNotificationAsync(id))
        )
    }

    private allowed(): Promise<boolean> {
        this.permission ??= (async () => {
            const current = await getPermissionsAsync()
            if (current.granted) return true
            if (!current.canAskAgain) return false
            return (await requestPermissionsAsync()).granted
        })()
        return this.permission
    }

    private ensureChannels(): Promise<void> {
        if (Platform.OS !== 'android') return Promise.resolve()
        this.channels ??= (async () => {
            await setNotificationChannelAsync(NotificationChannels.workout.id, {
                name: NotificationChannels.workout.name,
                importance: AndroidImportance.HIGH,
                vibrationPattern: [0, 250, 150, 250],
            })
            await setNotificationChannelAsync(
                NotificationChannels.reminders.id,
                {
                    name: NotificationChannels.reminders.name,
                    importance: AndroidImportance.DEFAULT,
                }
            )
        })()
        return this.channels
    }
}
