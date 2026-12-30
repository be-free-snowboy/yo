import { PHASE_END_ID_PREFIX } from '@yo/coach'
import {
    setNotificationHandler,
    type NotificationBehavior,
} from 'expo-notifications'
import { Platform } from 'react-native'
import type { NotificationContent } from '../../components/Notifications'
import { ONGOING_NOTIFICATION_ID } from './notification-channels'

const HIDDEN = {
    shouldShowBanner: false,
    shouldShowList: false,
    shouldPlaySound: false,
    shouldSetBadge: false,
} satisfies NotificationBehavior

/** Send incoming foreground alerts through the app's notification host. */
export function subscribeToForegroundNotifications(
    notify: (content: NotificationContent) => void
): () => void {
    setNotificationHandler({
        handleNotification: async ({ request }) => {
            // Android's silent lock-screen workout state belongs in its notification list.
            if (request.identifier === ONGOING_NOTIFICATION_ID)
                return { ...HIDDEN, shouldShowList: true }
            // The live workout already announces phase boundaries with voice cues.
            if (request.identifier.startsWith(`${PHASE_END_ID_PREFIX}.`))
                return HIDDEN
            const title = request.content.title?.trim()
            const body = request.content.body?.trim()
            const message = title || body
            if (message)
                notify({
                    tone: 'info',
                    message,
                    ...(title && body ? { detail: body } : {}),
                })
            return {
                ...HIDDEN,
                shouldPlaySound:
                    Platform.OS === 'ios' && Boolean(request.content.sound),
            }
        },
    })
    return () => setNotificationHandler(null)
}
