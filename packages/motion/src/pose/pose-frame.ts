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

export function isCompleteFrame(frame: PoseFrame): boolean {
    return frame.landmarks.length === LANDMARK_COUNT && frame.aspectRatio > 0
}
