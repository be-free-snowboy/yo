import type { CountingMode, RunnerPhase, SetReview } from '@yo/coach'
import type { RateLevel, RejectionReason, TrackingStatus } from '@yo/motion'
import type { ExerciseId, SessionId, Target } from '@yo/domain'
import type { CameraCoachView } from './camera-set-coach'

/** How the last camera set went: shown in the rest that follows it. */
export interface WorkoutSetReview extends SetReview {
    readonly exerciseId: ExerciseId
}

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
    /** The camera coach of the current set: getting ready, corrections, trouble. */
    readonly camera?: CameraCoachView
    /**
     * The camera should be open: in a camera set and in the countdown or rest before one,
     * so it is already running when the set begins. Poses are only read during the set.
     */
    readonly cameraOpen: boolean
    readonly review?: WorkoutSetReview
    /**
     * Taps count this camera set: the camera fell back (10 Hz gate, rest noise) or the
     * user chose to count by hand (`countByHand`, e.g. no camera permission).
     */
    readonly tapCounting?: boolean
    /**
     * The camera saw a movement it did not count (too fast, too slow, too shallow or
     * partly out of frame), within the last few seconds of the current set. The screen
     * offers "+1" for it; the field disappears after `REJECTION_NOTICE_MS` or a +1.
     */
    readonly rejected?: {
        readonly reason: RejectionReason
        readonly at: number
    }
    /** Voice cues play in this workout (starts from the 설정 preference; `setVoice`). */
    readonly voice: boolean
    readonly completedSets: number
    readonly plannedSets: number
    readonly minimal: boolean
    /** Exercises whose movement is learned in their first camera set today. */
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
