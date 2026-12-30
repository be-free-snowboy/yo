import { Landmark as L } from '@yo/domain'
import {
    MIN_VISIBILITY,
    effectiveVisibility,
    isCompleteFrame,
    type PoseFrame,
} from '../pose/pose-frame'

/** Joints drawn on the user (left side first; the face and fingers are left out). */
export const SKELETON_JOINTS: readonly number[] = [
    L.LEFT_SHOULDER,
    L.RIGHT_SHOULDER,
    L.LEFT_ELBOW,
    L.RIGHT_ELBOW,
    L.LEFT_WRIST,
    L.RIGHT_WRIST,
    L.LEFT_HIP,
    L.RIGHT_HIP,
    L.LEFT_KNEE,
    L.RIGHT_KNEE,
    L.LEFT_ANKLE,
    L.RIGHT_ANKLE,
    L.LEFT_FOOT_INDEX,
    L.RIGHT_FOOT_INDEX,
]

/** Lines of the skeleton, as pairs of landmark indices. */
export const SKELETON_BONES: readonly (readonly [number, number])[] = [
    [L.LEFT_SHOULDER, L.RIGHT_SHOULDER],
    [L.LEFT_HIP, L.RIGHT_HIP],
    [L.LEFT_SHOULDER, L.LEFT_HIP],
    [L.RIGHT_SHOULDER, L.RIGHT_HIP],
    [L.LEFT_SHOULDER, L.LEFT_ELBOW],
    [L.LEFT_ELBOW, L.LEFT_WRIST],
    [L.RIGHT_SHOULDER, L.RIGHT_ELBOW],
    [L.RIGHT_ELBOW, L.RIGHT_WRIST],
    [L.LEFT_HIP, L.LEFT_KNEE],
    [L.LEFT_KNEE, L.LEFT_ANKLE],
    [L.LEFT_ANKLE, L.LEFT_FOOT_INDEX],
    [L.RIGHT_HIP, L.RIGHT_KNEE],
    [L.RIGHT_KNEE, L.RIGHT_ANKLE],
    [L.RIGHT_ANKLE, L.RIGHT_FOOT_INDEX],
]

export interface ViewSize {
    readonly width: number
    readonly height: number
}

export interface ProjectionOptions {
    /** How the camera picture fills the view (the preview's own resize mode). */
    readonly fit: 'cover' | 'contain'
    /** The preview is a selfie mirror, while frames are not. */
    readonly mirrored: boolean
}

/** A landmark in view points; `null` where the joint is not clear enough to draw. */
export type ProjectedJoint = { readonly x: number; readonly y: number } | null

/**
 * Places a frame's landmarks on the camera preview: the same scale, crop and mirroring
 * the preview applies to the picture. A joint the model is only guessing at is left out,
 * so the skeleton never points at an empty spot.
 */
export function projectSkeleton(
    frame: PoseFrame,
    view: ViewSize,
    options: ProjectionOptions = { fit: 'cover', mirrored: true }
): readonly ProjectedJoint[] {
    if (!isCompleteFrame(frame) || view.width <= 0 || view.height <= 0)
        return []
    const pictureWidth = frame.aspectRatio
    const scale = (options.fit === 'cover' ? Math.max : Math.min)(
        view.width / pictureWidth,
        view.height
    )
    const left = (view.width - pictureWidth * scale) / 2
    const top = (view.height - scale) / 2
    return frame.landmarks.map((p) => {
        if (effectiveVisibility(p) < MIN_VISIBILITY) return null
        const u = options.mirrored ? 1 - p.x : p.x
        return { x: left + u * pictureWidth * scale, y: top + p.y * scale }
    })
}
