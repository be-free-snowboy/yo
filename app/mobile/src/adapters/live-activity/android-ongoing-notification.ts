import type { LiveActivity } from '@yo/application'
import type { LockScreenState } from '@yo/coach'
import {
    AndroidImportance,
    dismissNotificationAsync,
    scheduleNotificationAsync,
    setNotificationChannelAsync,
} from 'expo-notifications'
import {
    NotificationChannels,
    ONGOING_NOTIFICATION_ID,
} from '../notifications/notification-channels'
import { toWorkoutActivityProps } from './workout-activity-props'

/**
 * Android's lock-screen state: an ongoing (non-dismissable), silent notification that is
 * replaced on every phase change. Android notifications cannot run a countdown, so the
 * body names the clock time the phase ends ("19:42까지"); set-end alerts still come from
 * the scheduled notifications.
 */
export class AndroidOngoingNotification implements LiveActivity {
    private channel: Promise<unknown> | undefined

    constructor(
        private readonly now: () => number = Date.now,
        private readonly formatTime: (epochMs: number) => string = (ms) =>
            new Date(ms).toLocaleTimeString('ko-KR', {
                hour: '2-digit',
                minute: '2-digit',
            })
    ) {}

    start(state: LockScreenState): Promise<void> {
        return this.post(state, true)
    }

    update(state: LockScreenState): Promise<void> {
        return this.post(state, true)
    }

    async end(state?: LockScreenState): Promise<void> {
        await dismissNotificationAsync(ONGOING_NOTIFICATION_ID).catch(
            () => undefined
        )
        if (state) await this.post(state, false)
    }

    private async post(state: LockScreenState, ongoing: boolean) {
        this.channel ??= setNotificationChannelAsync(
            NotificationChannels.ongoing.id,
            {
                name: NotificationChannels.ongoing.name,
                importance: AndroidImportance.LOW,
                sound: null,
                vibrationPattern: null,
            }
        )
        await this.channel
        const props = toWorkoutActivityProps(state, this.now())
        const until =
            props.endsAt !== undefined
                ? ` · ${this.formatTime(props.endsAt)}까지`
                : props.staticTime !== undefined
                  ? ` · ${props.staticTime} 남음`
                  : ''
        await scheduleNotificationAsync({
            identifier: ONGOING_NOTIFICATION_ID,
            content: {
                title: `${props.title} · ${props.progressText}`,
                body: `${props.phaseLabel} · ${props.subtitle}${until}`,
                sticky: ongoing,
                autoDismiss: !ongoing,
                sound: false,
                color: props.tint,
            },
            trigger: { channelId: NotificationChannels.ongoing.id },
        }).catch(() => undefined)
    }
}
