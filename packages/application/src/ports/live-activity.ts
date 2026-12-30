import type { LockScreenState } from '@yo/coach'

/**
 * Lock-screen / Dynamic Island countdown (iOS Live Activity, Android ongoing
 * notification). The OS counts down to `endsAt` natively.
 */
export interface LiveActivity {
    start(state: LockScreenState): Promise<void>
    update(state: LockScreenState): Promise<void>
    /** Ends the activity, leaving `state` (if given) as its final content. */
    end(state?: LockScreenState): Promise<void>
}
