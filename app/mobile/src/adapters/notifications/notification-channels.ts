/**
 * Android notification channels (iOS ignores them). Set-end alerts must sound and
 * vibrate with the phone face down (P1); reminders are ordinary; the ongoing workout
 * notification is silent and only shows the state.
 */
export const NotificationChannels = {
    workout: { id: 'yo.workout', name: '운동 진행 알림' },
    reminders: { id: 'yo.reminders', name: '운동 리마인더' },
    ongoing: { id: 'yo.ongoing', name: '진행 중인 운동' },
} as const

export type NotificationChannelKey = keyof typeof NotificationChannels

export const ONGOING_NOTIFICATION_ID = 'yo.live-activity'
