import { useRouter } from 'expo-router'
import { useEffect } from 'react'
import { Routes } from '../navigation/routes'
import { useYo } from './YoProvider'

/**
 * Once per launch: re-plan the action-plan reminders (time zone or plans may have
 * changed) and resume a workout the OS killed — the journal is replayed and every timed
 * set that elapsed meanwhile is logged (invariant 6), then the run screen reopens.
 */
export function StartupEffects() {
    const app = useYo()
    const router = useRouter()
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
    return null
}
