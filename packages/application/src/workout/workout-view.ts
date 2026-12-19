import type { CountingMode, RunnerPhase } from '@yo/coach'
import type { RateLevel, TrackingStatus } from '@yo/motion'
import type { ExerciseId, SessionId, Target } from '@yo/domain'

/** What the camera and timer run screens render. */
export interface WorkoutView {
    readonly sessionId: SessionId
    readonly phase: RunnerPhase['kind']
    readonly exerciseId?: ExerciseId
    readonly exerciseName?: string
    /** 1-based set number within the current exercise. */
    readonly setNumber?: number
    readonly setsInItem?: number
    readonly mode?: CountingMode
    /** Today's target for the current set (may be lighter than the goal). */
    readonly target?: Target
    /** Why today's dose differs from the goal. */
    readonly adjustment?: string
    /** Timed phases: absolute deadline and what is left (computed, never counted). */
    readonly endsAt?: number
    readonly remainingMs?: number
    readonly progress?: number
    /** Reps of the current camera or manual set. */
    readonly count?: number
    readonly tracking?: TrackingStatus
    readonly rateLevel?: RateLevel
    /** The camera fell back to tap counting (10 Hz gate). */
    readonly tapCounting?: boolean
    readonly completedSets: number
    readonly plannedSets: number
    readonly minimal: boolean
    /** Exercises counted by hand because their starter template needs the trial. */
    readonly trialRequired: readonly ExerciseId[]
    readonly finished?: {
        readonly reason: 'completed' | 'ended'
        readonly completedSets: number
        readonly metSets: number
        readonly plannedSets: number
    }
}

/** Pushed to subscribers after every change (frames, ticks, commands). */
export type WorkoutChange =
    | { readonly type: 'view'; readonly view: WorkoutView }
    /** A background step (a set stopped by the camera) failed unexpectedly. */
    | { readonly type: 'error'; readonly error: unknown }
