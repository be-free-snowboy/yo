import { useRouter } from 'expo-router'
import { useEffect } from 'react'
import { AppState } from 'react-native'
import { subscribeToForegroundNotifications } from '../adapters/notifications/foreground-notifications'
import { useNotification } from '../components/Notifications'
import { Routes } from '../navigation/routes'
import { useYo } from './YoProvider'

/**
 * Once per launch: re-plan the action-plan reminders (time zone or plans may have
 * changed) and resume a workout the OS killed — the journal is replayed and every timed
 * set that elapsed meanwhile is logged (invariant 6), then the run screen reopens.
 *
 * The reminders are planned two weeks ahead, so they are re-planned every time the app
 * comes back to the foreground too: an app the OS keeps suspended for weeks is never
 * launched again, and its reminders would silently run out (final trial, F6).
 */
export function StartupEffects() {
    const app = useYo()
    const router = useRouter()
    const notify = useNotification()
    useEffect(() => subscribeToForegroundNotifications(notify), [notify])
    useEffect(() => {
        void app.rescheduleReminders.execute().catch(() => undefined)
        void app.workout
            .resumeUnfinished()
            .then((resumed) => {
                if (
                    resumed.ok &&
                    resumed.value &&
                    resumed.value.phase !== 'finished'
                )
                    router.push(Routes.workout)
            })
            .catch(() => undefined)
    }, [app, router])
    useEffect(() => {
        const sub = AppState.addEventListener('change', (state) => {
            if (state === 'active')
                void app.rescheduleReminders.execute().catch(() => undefined)
        })
        return () => sub.remove()
    }, [app])
    return null
}
