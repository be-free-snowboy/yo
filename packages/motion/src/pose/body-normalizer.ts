import { LANDMARK_COUNT, Landmark } from '@yo/domain'
import {
    MIN_VISIBILITY,
    effectiveVisibility,
    isCompleteFrame,
    type PoseFrame,
} from './pose-frame'

/**
 * A pose in body units: origin at the hip midpoint, scaled by torso length
 * (shoulder midpoint → hip midpoint), y pointing up. Removes body size and camera
 * distance (spec "정규화").
 */
export interface NormalizedPose {
    readonly timestampMs: number
    /** x, y, z per landmark in torso lengths relative to the hip midpoint. */
    readonly points: Float32Array
    readonly visibility: Float32Array
    /**
     * Height of the hip midpoint above the image bottom in torso lengths — an absolute
     * vertical reference for height signals (hips rise on a step even though they are
     * the origin of `points`).
     */
    readonly hipElevation: number
    /** Torso length in image-height units (diagnostic, camera distance proxy). */
    readonly torsoLength: number
}

export interface BodyNormalizerOptions {
    /**
     * Smoothing of the torso scale between frames (0 = frozen, 1 = no smoothing); the
     * first `1 / scaleSmoothing` frames are averaged evenly. Every height is divided by
     * this scale, so its noise is the height signal's: at 0.15 a noisy camera's torso
     * estimate made the hip "rise" for half a second at a time, enough to cross both
     * thresholds of a low step (trial #5, M8). At 0.02 (about 2 s at 24 fps) the scale
     * still follows a user who steps closer, and the noise it adds is a fraction.
     */
    readonly scaleSmoothing: number
    /** Torso length below this (image-height units) means the body is too small / absent. */
    readonly minTorsoLength: number
}

const DEFAULTS: BodyNormalizerOptions = {
    scaleSmoothing: 0.02,
    minTorsoLength: 0.05,
}

/**
 * Converts raw frames into `NormalizedPose`s. Stateful only in the torso scale, which
 * is smoothed so a single noisy shoulder estimate cannot rescale the whole body.
 */
export class BodyNormalizer {
    private scale: number | undefined
    private scaleSamples = 0
    private readonly options: BodyNormalizerOptions

    constructor(options: Partial<BodyNormalizerOptions> = {}) {
        this.options = { ...DEFAULTS, ...options }
    }

    reset(): void {
        this.scale = undefined
        this.scaleSamples = 0
    }

    /** Returns `null` when the torso anchors are missing or the body is too small. */
    normalize(frame: PoseFrame): NormalizedPose | null {
        if (!isCompleteFrame(frame)) return null
        const lm = frame.landmarks
        const anchors = [
            Landmark.LEFT_SHOULDER,
            Landmark.RIGHT_SHOULDER,
            Landmark.LEFT_HIP,
            Landmark.RIGHT_HIP,
        ]
        if (anchors.some((i) => effectiveVisibility(lm[i]) < MIN_VISIBILITY))
            return null

        const ar = frame.aspectRatio
        // Work in image-height units so x and y share a metric.
        const px = (i: number) => (lm[i]?.x ?? 0) * ar
        const py = (i: number) => lm[i]?.y ?? 0
        const hipX = (px(Landmark.LEFT_HIP) + px(Landmark.RIGHT_HIP)) / 2
        const hipY = (py(Landmark.LEFT_HIP) + py(Landmark.RIGHT_HIP)) / 2
        const shX =
            (px(Landmark.LEFT_SHOULDER) + px(Landmark.RIGHT_SHOULDER)) / 2
        const shY =
            (py(Landmark.LEFT_SHOULDER) + py(Landmark.RIGHT_SHOULDER)) / 2
        const torso = Math.hypot(shX - hipX, shY - hipY)
        // Written so NaN fails too: the smoothed scale must never become non-finite.
        if (!(torso >= this.options.minTorsoLength) || !Number.isFinite(torso))
            return null

        this.scaleSamples += 1
        // A running mean until enough frames are in, then an exponential average.
        const rate = Math.max(
            this.options.scaleSmoothing,
            1 / this.scaleSamples
        )
        this.scale =
            this.scale === undefined
                ? torso
                : this.scale + rate * (torso - this.scale)
        const s = this.scale
        const points = new Float32Array(LANDMARK_COUNT * 3)
        const visibility = new Float32Array(LANDMARK_COUNT)
        for (let i = 0; i < LANDMARK_COUNT; i++) {
            const p = lm[i]
            if (!p || effectiveVisibility(p) === 0) continue
            points[i * 3] = (p.x * ar - hipX) / s
            points[i * 3 + 1] = -(p.y - hipY) / s
            points[i * 3 + 2] = (p.z * ar) / s
            visibility[i] = effectiveVisibility(p)
        }
        return {
            timestampMs: frame.timestampMs,
            points,
            visibility,
            hipElevation: (1 - hipY) / s,
            torsoLength: s,
        }
    }
}

export const NormalizedPoses = {
    x(pose: NormalizedPose, i: number): number {
        return pose.points[i * 3] ?? 0
    },
    y(pose: NormalizedPose, i: number): number {
        return pose.points[i * 3 + 1] ?? 0
    },
    visible(pose: NormalizedPose, i: number): boolean {
        return (pose.visibility[i] ?? 0) >= MIN_VISIBILITY
    },
} as const
