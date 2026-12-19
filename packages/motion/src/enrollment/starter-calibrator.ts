import { Result, type CameraView } from '@yo/domain'
import type { PoseFrame } from '../pose/pose-frame'
import type { CountingSpec } from '../counting/rep-counting-session'
import {
    EnrollmentError,
    MotionEnrollment,
    type EnrollmentOptions,
    type TemplateDraft,
} from './motion-enrollment'

/** A library starter motion (signal + defaults) — mirrors `@yo/domain`'s `StarterMotion`. */
export interface StarterSpec extends CountingSpec {
    readonly view: CameraView
    readonly refRange: number
}

/**
 * Turns a starter template into a personal one from the user's own 5-rep trial
 * (B2): the starter fixes *which* signal to watch; the trial supplies *how far* this
 * user, on this step box, in front of this camera, actually moves. Thresholds land at
 * 30 % / 70 % of the user's own range, so a 10 cm step or a tall user count as well as
 * the 20 cm step the defaults assume — without recording a reference clip first.
 */
export class StarterCalibrator {
    private readonly enrollment: MotionEnrollment

    constructor(options: Partial<EnrollmentOptions> = {}) {
        this.enrollment = new MotionEnrollment(options)
    }

    fromTrial(
        starter: StarterSpec,
        trialFrames: readonly PoseFrame[]
    ): Result<TemplateDraft, EnrollmentError> {
        const enrollment = new MotionEnrollment({
            candidates: [starter.signal],
            minAmplitude: 0.04,
            noiseCorrection: true,
        })
        const analyzed = enrollment.analyze(trialFrames, starter.view)
        if (!analyzed.ok) return Result.err(analyzed.error)
        const draft = analyzed.value.best
        if (draft.restSide !== starter.restSide) {
            return Result.err(
                new EnrollmentError(
                    'enrollment.rest_side_mismatch',
                    'The trial does not start and end at the expected rest position'
                )
            )
        }
        // Keep the starter's tempo window when it is wider (the trial is only 5 reps).
        return Result.ok({
            ...draft,
            repMs: {
                min: Math.min(draft.repMs.min, starter.repMs.min),
                max: Math.max(draft.repMs.max, starter.repMs.max),
            },
        })
    }

    /** Exposed for tests and tooling. */
    get engine(): MotionEnrollment {
        return this.enrollment
    }
}
