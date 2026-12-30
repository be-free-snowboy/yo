import type { PoseFrame, PosePoint } from '@yo/motion'
import {
    POSE_LANDMARK_COUNT,
    RAW_FORMAT_VERSION,
    RawStatus,
    type RawRotation,
    type RawStatusCode,
} from '../raw-frame'
import { mirroredLandmarkIndex } from '../to-pose-frame'

export interface RawHeaderOptions {
    readonly status?: RawStatusCode
    readonly timestampMs?: number
    readonly width?: number
    readonly height?: number
    readonly inferenceMs?: number
    readonly rotationCw?: RawRotation
    readonly mirrored?: boolean
}

export function rawHeader(options: RawHeaderOptions = {}): number[] {
    return [
        RAW_FORMAT_VERSION,
        options.status ?? RawStatus.pose,
        options.timestampMs ?? 1_766_000_000_000,
        options.width ?? 480,
        options.height ?? 640,
        options.inferenceMs ?? 18,
        options.rotationCw ?? 0,
        options.mirrored ? 1 : 0,
    ]
}

/** A `pose` result whose landmark i is produced by `point(i)` (raw image space). */
export function rawPose(
    options: RawHeaderOptions = {},
    point: (i: number) => PosePoint = (i) => ({
        x: 0.2 + i * 0.01,
        y: 0.1 + i * 0.02,
        z: -0.05 + i * 0.001,
        visibility: 0.9,
    })
): number[] {
    const raw = rawHeader({ ...options, status: RawStatus.pose })
    for (let i = 0; i < POSE_LANDMARK_COUNT; i++) {
        const p = point(i)
        raw.push(p.x, p.y, p.z, p.visibility)
    }
    return raw
}

/**
 * The inverse of `toPoseFrame`: what the native plugin would report for `frame` if
 * the landmarker saw the scene rotated so that `rotationCw` turns it upright, and
 * mirrored when `mirrored` (where the model then labels the subject's sides swapped).
 */
export function encodeFrame(
    frame: PoseFrame,
    rotationCw: RawRotation,
    mirrored: boolean,
    uprightHeight = 640
): number[] {
    const uprightWidth = frame.aspectRatio * uprightHeight
    const quarterTurn = rotationCw === 90 || rotationCw === 270
    const width = quarterTurn ? uprightHeight : uprightWidth
    const height = quarterTurn ? uprightWidth : uprightHeight
    const raw = rawHeader({
        timestampMs: frame.timestampMs,
        width,
        height,
        inferenceMs: frame.inferenceMs ?? 0,
        rotationCw,
        mirrored,
    })
    for (let i = 0; i < POSE_LANDMARK_COUNT; i++) {
        const source = mirrored
            ? frame.landmarks[mirroredLandmarkIndex(i)]
            : frame.landmarks[i]
        if (!source) throw new Error(`missing landmark ${i}`)
        const x = mirrored ? 1 - source.x : source.x
        const [u, v] = unrotate(x, source.y, rotationCw)
        raw.push(u, v, (source.z * uprightWidth) / width, source.visibility)
    }
    return raw
}

function unrotate(
    x: number,
    y: number,
    rotationCw: RawRotation
): readonly [number, number] {
    switch (rotationCw) {
        case 0:
            return [x, y]
        case 90:
            return [y, 1 - x]
        case 180:
            return [1 - x, 1 - y]
        case 270:
            return [1 - y, x]
    }
}
