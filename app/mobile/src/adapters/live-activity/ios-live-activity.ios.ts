import type { LiveActivity } from '@yo/application'
import type { LockScreenState } from '@yo/coach'
import type { LiveActivity as ActivityHandle } from 'expo-widgets'
import { workoutActivityFactory } from './workout-activity.ios'
import {
    toWorkoutActivityProps,
    type WorkoutActivityProps,
} from './workout-activity-props'

/**
 * iOS Live Activity (expo-widgets, ActivityKit): the lock screen and Dynamic Island
 * count down to `endsAt` natively, even while the app is suspended (§4). Failures
 * (Live Activities switched off in Settings, unsupported device) are swallowed: the
 * workout never depends on the lock screen.
 */
export class IosLiveActivity implements LiveActivity {
    private current: ActivityHandle<WorkoutActivityProps> | undefined

    constructor(private readonly now: () => number = Date.now) {}

    async start(state: LockScreenState): Promise<void> {
        await this.end()
        try {
            this.current = workoutActivityFactory().start(
                toWorkoutActivityProps(state, this.now()),
                'yo://workout'
            )
        } catch {
            this.current = undefined
        }
    }

    async update(state: LockScreenState): Promise<void> {
        if (!this.current) return this.start(state)
        try {
            await this.current.update(toWorkoutActivityProps(state, this.now()))
        } catch {
            this.current = undefined
        }
    }

    async end(state?: LockScreenState): Promise<void> {
        const activity = this.current
        this.current = undefined
        if (!activity) return
        try {
            await activity.end(
                'default',
                state ? toWorkoutActivityProps(state, this.now()) : undefined
            )
        } catch {
            // Already dismissed by the user or the system.
        }
    }
}
