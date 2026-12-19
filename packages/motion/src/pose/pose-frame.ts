import { LANDMARK_COUNT } from '@yo/domain'

/** One landmark as reported by MediaPipe: image-normalized x/y (y down), relative z. */
export interface PosePoint {
    readonly x: number
    readonly y: number
    readonly z: number
    /** 0–1 likelihood that the landmark is visible (not occluded). */
    readonly visibility: number
}

/**
 * One pose-inference result. Coordinates are normalized to the camera image, so
 * `aspectRatio` (width ÷ height) is required to measure true angles and distances.
 */
export interface PoseFrame {
    readonly timestampMs: number
    readonly landmarks: readonly PosePoint[]
    readonly aspectRatio: number
    /** Inference latency reported by the native module (diagnostics). */
    readonly inferenceMs?: number
}

/** Landmarks below this visibility are treated as missing. */
export const MIN_VISIBILITY = 0.5

/**
 * A frame the pipeline can trust structurally: 33 landmarks, a finite timestamp and a
 * finite positive aspect ratio. Individual landmarks may still be unusable — see
 * `effectiveVisibility`.
 */
export function isCompleteFrame(frame: PoseFrame): boolean {
    return (
        frame.landmarks.length === LANDMARK_COUNT &&
        Number.isFinite(frame.timestampMs) &&
        Number.isFinite(frame.aspectRatio) &&
        frame.aspectRatio > 0
    )
}

/**
 * Visibility with defensive validation at the native boundary: a landmark with any
 * non-finite coordinate or visibility counts as invisible, so a single NaN from the
 * pose model can never poison downstream state.
 */
export function effectiveVisibility(point: PosePoint | undefined): number {
    if (!point) return 0
    const { x, y, z, visibility } = point
    if (
        !Number.isFinite(x) ||
        !Number.isFinite(y) ||
        !Number.isFinite(z) ||
        !Number.isFinite(visibility)
    )
        return 0
    return visibility
}
