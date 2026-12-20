import type { LiveActivity } from '@yo/application'
import { AndroidOngoingNotification } from './android-ongoing-notification'

/** Android: an ongoing notification (Live Activities are iOS-only). */
export const createLiveActivity = (): LiveActivity =>
    new AndroidOngoingNotification()
