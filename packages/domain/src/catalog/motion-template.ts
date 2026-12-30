import { Result } from '../shared/result'
import { ValidationError } from '../shared/errors'
import type { ExerciseId, TemplateId } from '../shared/ids'
import { LANDMARK_COUNT, TEMPLATE_STRIDE } from '../pose/landmarks'
import { SignalSpecs, type SignalSpec } from '../pose/signal-spec'

export type CameraView = 'front' | 'side'
/** Where the signal sits between repetitions (see ADR 0006). */
export type RestSide = 'low' | 'high'

export interface RepThresholds {
    readonly low: number
    readonly high: number
}

export interface RepDurationRange {
    readonly min: number
    readonly max: number
}

export interface MotionTemplateProps {
    readonly id: TemplateId
    readonly exerciseId: ExerciseId
    readonly version: number
    readonly view: CameraView
    readonly fps: number
    /**
     * Normalized reference skeleton, frame × 33 × (x, y, z). May be empty for starter
     * templates. The entity keeps a private copy; treat the array as read-only.
     */
    readonly frames: Float32Array
    readonly signal: SignalSpec
    readonly thresholds: RepThresholds
    readonly restSide: RestSide
    readonly repMs: RepDurationRange
    /** Range of motion of the reference (degrees or torso lengths). */
    readonly refRange: number
}

const FRAME_SIZE = LANDMARK_COUNT * TEMPLATE_STRIDE

/**
 * How one exercise is recognised and counted from the skeleton. Produced by motion
 * enrollment (or shipped as a starter template) and confirmed by a 5-rep trial.
 */
export class MotionTemplate implements MotionTemplateProps {
    declare readonly id: TemplateId
    declare readonly exerciseId: ExerciseId
    declare readonly version: number
    declare readonly view: CameraView
    declare readonly fps: number
    declare readonly signal: SignalSpec
    declare readonly thresholds: RepThresholds
    declare readonly restSide: RestSide
    declare readonly repMs: RepDurationRange
    declare readonly refRange: number

    /** Private copy: a typed array cannot be frozen, so it is never handed out. */
    readonly #frames: Float32Array

    private constructor(props: MotionTemplateProps) {
        const { frames, ...rest } = props
        Object.assign(this, rest)
        this.#frames = frames
        Object.freeze(this)
    }

    /** A copy of the reference frames (trial #1 m6: the template stays immutable). */
    get frames(): Float32Array {
        return new Float32Array(this.#frames)
    }

    /**
     * A starter template (no recorded frames, generic thresholds) must be calibrated by
     * the 5-rep trial before it counts a workout: uncalibrated, it can count noise on
     * other bodies (trial #2, m8). The trial's result is saved as the next version.
     */
    isStarter(): boolean {
        return this.#frames.length === 0
    }

    static create(
        props: MotionTemplateProps
    ): Result<MotionTemplate, ValidationError> {
        const fail = (code: string, message: string) =>
            Result.err<ValidationError, MotionTemplate>(
                new ValidationError(`template.${code}`, message)
            )
        if (!Number.isInteger(props.version) || props.version < 1)
            return fail('version', 'version must be a positive integer')
        if (!(props.fps > 0 && props.fps <= 240))
            return fail('fps', 'fps must be in (0, 240]')
        if (props.frames.length % FRAME_SIZE !== 0)
            return fail(
                'frames',
                `frames length must be a multiple of ${FRAME_SIZE}`
            )
        if (!props.frames.every(Number.isFinite))
            return fail('frames', 'frames must be finite numbers')
        const signal = SignalSpecs.parse(props.signal)
        if (!signal.ok) return Result.err(signal.error)
        const { low, high } = props.thresholds
        if (!(Number.isFinite(low) && Number.isFinite(high) && low < high))
            return fail('thresholds', 'thresholds must satisfy low < high')
        const { min, max } = props.repMs
        if (!(min > 0 && max > min && max <= 60_000))
            return fail('rep_ms', 'repMs must satisfy 0 < min < max ≤ 60000')
        if (!(props.refRange > 0 && Number.isFinite(props.refRange)))
            return fail('ref_range', 'refRange must be positive')
        if (props.restSide !== 'low' && props.restSide !== 'high')
            return fail('rest_side', 'restSide must be low or high')
        if (props.view !== 'front' && props.view !== 'side')
            return fail('view', 'view must be front or side')
        return Result.ok(
            new MotionTemplate({
                ...props,
                frames: new Float32Array(props.frames),
                signal: signal.value,
                thresholds: Object.freeze({ low, high }),
                repMs: Object.freeze({ min, max }),
            })
        )
    }

    get frameCount(): number {
        return this.#frames.length / FRAME_SIZE
    }

    /** A new version for the same exercise (re-enrollment keeps history). */
    nextVersion(
        changes: Partial<
            Omit<MotionTemplateProps, 'id' | 'exerciseId' | 'version'>
        > & { id: TemplateId }
    ): Result<MotionTemplate, ValidationError> {
        return MotionTemplate.create({
            ...this.toProps(),
            ...changes,
            version: this.version + 1,
        })
    }

    toProps(): MotionTemplateProps {
        return {
            id: this.id,
            exerciseId: this.exerciseId,
            version: this.version,
            view: this.view,
            fps: this.fps,
            frames: this.frames,
            signal: this.signal,
            thresholds: this.thresholds,
            restSide: this.restSide,
            repMs: this.repMs,
            refRange: this.refRange,
        }
    }
}
