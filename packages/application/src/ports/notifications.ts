/** A local notification at an absolute instant. */
export interface LocalNotification {
    /** Unique; groups share a prefix so they can be cancelled together. */
    readonly id: string
    /** Epoch ms. */
    readonly at: number
    readonly title: string
    readonly body: string
}

/** Local (on-device) notifications: set-end alerts and action-plan reminders. */
export interface NotificationScheduler {
    schedule(notifications: readonly LocalNotification[]): Promise<void>
    /** Cancels every pending notification whose id starts with `prefix`. */
    cancelByPrefix(prefix: string): Promise<void>
}
