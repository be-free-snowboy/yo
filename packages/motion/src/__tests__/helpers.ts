import { LANDMARK_COUNT, Landmark } from '@yo/domain'
import type { PoseFrame, PosePoint } from '../pose/pose-frame'

/** A standing skeleton in image coordinates with overrides for specific joints. */
export function frame(
    timestampMs: number,
    overrides: Partial<Record<number, Partial<PosePoint>>> = {},
    aspectRatio = 1
): PoseFrame {
    const landmarks: PosePoint[] = Array.from(
        { length: LANDMARK_COUNT },
        () => ({ x: 0.5, y: 0.5, z: 0, visibility: 0.99 })
    )
    const put = (i: number, x: number, y: number) => {
        landmarks[i] = { x, y, z: 0, visibility: 0.99 }
    }
    put(Landmark.LEFT_SHOULDER, 0.5, 0.3)
    put(Landmark.RIGHT_SHOULDER, 0.5, 0.3)
    put(Landmark.LEFT_HIP, 0.5, 0.5)
    put(Landmark.RIGHT_HIP, 0.5, 0.5)
    put(Landmark.LEFT_KNEE, 0.5, 0.7)
    put(Landmark.RIGHT_KNEE, 0.5, 0.7)
    put(Landmark.LEFT_ANKLE, 0.5, 0.9)
    put(Landmark.RIGHT_ANKLE, 0.5, 0.9)
    for (const [i, p] of Object.entries(overrides)) {
        const idx = Number(i)
        landmarks[idx] = { ...(landmarks[idx] as PosePoint), ...p }
    }
    return { timestampMs, landmarks, aspectRatio }
}
