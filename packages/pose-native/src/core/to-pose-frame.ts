import type { PoseFrame, PosePoint } from '@yo/motion'
import {
    isRawRotation,
    isRawStatusCode,
    POSE_LANDMARK_COUNT,
    RAW_FORMAT_VERSION,
    RAW_HEADER_LENGTH,
    RAW_POSE_LENGTH,
    RAW_VALUES_PER_LANDMARK,
    RawField,
    RawStatus,
    type RawRotation,
    type RawStatusCode,
} from './raw-frame'

/**
 * Boundary conversion from the native plugin's raw array (`raw-frame.ts`) to the
 * `PoseFrame` that `@yo/motion` consumes. Pure and free of React Native, so every
 * rule below is unit-tested in plain Node.
 *
 * Output space ("upright optical image"): x, y normalized to the image as a person
 * would see it upright and **not mirrored** (y down), and landmark labels are the
 * subject's own sides, as `@yo/motion` expects (`Landmark.LEFT_HIP` is the subject's
 * left hip). Concretely:
 *
 * 1. **Orientation.** The image the landmarker saw is turned upright by rotating it
 *    `rotationCw` degrees clockwise; coordinates follow, width and height swap for
 *    90° / 270°, and z (in units of the landmarker's image width) is rescaled to the
 *    upright width.
 * 2. **Mirroring.** When that image was a selfie mirror, x is flipped back and
 *    left/right landmarks are swapped: on a mirrored image the model labels the
 *    subject's left side as "right".
 *
 * Malformed input never throws; it comes back as `{ kind: 'rejected' }`.
 */
export type PoseConversion =
    | { readonly kind: 'frame'; readonly frame: PoseFrame }
    /** The plugin reported a problem instead of an inference (model missing, …). */
    | { readonly kind: 'issue'; readonly status: NativeIssueStatus }
    /** Nothing to deliver and nothing wrong (a frame dropped while busy). */
    | { readonly kind: 'skipped' }
    | { readonly kind: 'rejected'; readonly reason: RejectReason }

export type NativeIssueStatus = Exclude<
    RawStatusCode,
    | typeof RawStatus.pose
    | typeof RawStatus.noPose
    | typeof RawStatus.busy
    | typeof RawStatus.ready
>

export type RejectReason =
    | 'notAnArray'
    | 'unsupportedVersion'
    | 'malformedHeader'
    | 'wrongLength'
    | 'nonFiniteLandmark'

/**
 * Left/right landmark pairs of BlazePose (MediaPipe pose landmark model indices
 * 1–32; the nose, 0, has no pair).
 */
const MIRROR_PAIRS: readonly (readonly [number, number])[] = [
    [1, 4],
    [2, 5],
    [3, 6],
    [7, 8],
    [9, 10],
    [11, 12],
    [13, 14],
    [15, 16],
    [17, 18],
    [19, 20],
    [21, 22],
    [23, 24],
    [25, 26],
    [27, 28],
    [29, 30],
    [31, 32],
]

const MIRROR_INDEX: readonly number[] = (() => {
    const table = Array.from({ length: POSE_LANDMARK_COUNT }, (_, i) => i)
    for (const [left, right] of MIRROR_PAIRS) {
        table[left] = right
        table[right] = left
    }
    return table
})()

/** The same joint on the other side of the body (the nose maps to itself). */
export function mirroredLandmarkIndex(index: number): number {
    return MIRROR_INDEX[index] ?? index
}

const INVISIBLE: PosePoint = Object.freeze({
    x: 0,
    y: 0,
    z: 0,
    visibility: 0,
})

/**
 * A no-pose inference becomes a frame whose 33 landmarks are all invisible: it is
 * still an inference (the 10 Hz gate must count it, or a user stepping out of view
 * would look like a failing camera), and the visibility gate turns it into the
 * "화면 안으로 들어와 주세요" prompt.
 */
const NO_POSE_LANDMARKS: readonly PosePoint[] = Object.freeze(
    Array.from({ length: POSE_LANDMARK_COUNT }, () => INVISIBLE)
)

interface Header {
    readonly status: RawStatusCode
    readonly timestampMs: number
    readonly width: number
    readonly height: number
    readonly inferenceMs: number
    readonly rotationCw: RawRotation
    readonly mirrored: boolean
}

export function toPoseFrame(raw: unknown): PoseConversion {
    if (!Array.isArray(raw)) return rejected('notAnArray')
    const values = raw as readonly unknown[]
    if (values.length < RAW_HEADER_LENGTH) return rejected('malformedHeader')
    if (values[RawField.version] !== RAW_FORMAT_VERSION)
        return rejected('unsupportedVersion')
    const status = values[RawField.status]
    if (typeof status !== 'number' || !isRawStatusCode(status))
        return rejected('malformedHeader')

    switch (status) {
        case RawStatus.busy:
        case RawStatus.ready:
            return { kind: 'skipped' }
        case RawStatus.modelMissing:
        case RawStatus.landmarkerUnavailable:
        case RawStatus.unsupportedFrame:
        case RawStatus.inferenceFailed:
            return { kind: 'issue', status }
        case RawStatus.noPose:
        case RawStatus.pose:
            break
    }

    const header = readHeader(values, status)
    if (!header) return rejected('malformedHeader')
    const expected =
        status === RawStatus.pose ? RAW_POSE_LENGTH : RAW_HEADER_LENGTH
    if (values.length !== expected) return rejected('wrongLength')

    const upright = uprightSize(header)
    const base = {
        timestampMs: header.timestampMs,
        aspectRatio: upright.width / upright.height,
        inferenceMs: header.inferenceMs,
    }
    if (status === RawStatus.noPose)
        return {
            kind: 'frame',
            frame: { ...base, landmarks: NO_POSE_LANDMARKS },
        }

    const landmarks = readLandmarks(values, header, upright.width)
    if (!landmarks) return rejected('nonFiniteLandmark')
    return { kind: 'frame', frame: { ...base, landmarks } }
}

function rejected(reason: RejectReason): PoseConversion {
    return { kind: 'rejected', reason }
}

function finite(value: unknown): value is number {
    return typeof value === 'number' && Number.isFinite(value)
}

function readHeader(
    values: readonly unknown[],
    status: RawStatusCode
): Header | null {
    const timestampMs = values[RawField.timestampMs]
    const width = values[RawField.width]
    const height = values[RawField.height]
    const inferenceMs = values[RawField.inferenceMs]
    const rotationCw = values[RawField.rotationCw]
    const mirrored = values[RawField.mirrored]
    if (
        !finite(timestampMs) ||
        timestampMs <= 0 ||
        !finite(width) ||
        width <= 0 ||
        !finite(height) ||
        height <= 0 ||
        !finite(inferenceMs) ||
        inferenceMs < 0 ||
        !finite(rotationCw) ||
        !isRawRotation(rotationCw) ||
        (mirrored !== 0 && mirrored !== 1)
    )
        return null
    return {
        status,
        timestampMs,
        width,
        height,
        inferenceMs,
        rotationCw,
        mirrored: mirrored === 1,
    }
}

function uprightSize(header: Header): { width: number; height: number } {
    const quarterTurn = header.rotationCw === 90 || header.rotationCw === 270
    return quarterTurn
        ? { width: header.height, height: header.width }
        : { width: header.width, height: header.height }
}

/** Rotates a normalized point of the landmarker's image into the upright image. */
function rotate(
    u: number,
    v: number,
    rotationCw: RawRotation
): readonly [number, number] {
    switch (rotationCw) {
        case 0:
            return [u, v]
        case 90:
            // Turning the image 90° clockwise sends its top-left corner to the top-right.
            return [1 - v, u]
        case 180:
            return [1 - u, 1 - v]
        case 270:
            return [v, 1 - u]
    }
}

function readLandmarks(
    values: readonly unknown[],
    header: Header,
    uprightWidth: number
): readonly PosePoint[] | null {
    // MediaPipe's z uses the scale of x, i.e. the width of the image it saw.
    const zScale = header.width / uprightWidth
    const converted: PosePoint[] = []
    for (let i = 0; i < POSE_LANDMARK_COUNT; i++) {
        const at = RAW_HEADER_LENGTH + i * RAW_VALUES_PER_LANDMARK
        const x = values[at]
        const y = values[at + 1]
        const z = values[at + 2]
        const visibility = values[at + 3]
        if (!finite(x) || !finite(y) || !finite(z) || !finite(visibility))
            return null
        const [ux, uy] = rotate(x, y, header.rotationCw)
        converted.push({
            x: header.mirrored ? 1 - ux : ux,
            y: uy,
            z: z * zScale,
            visibility: Math.min(1, Math.max(0, visibility)),
        })
    }
    if (!header.mirrored) return converted
    return converted.map(
        (_, i) => converted[mirroredLandmarkIndex(i)] ?? INVISIBLE
    )
}
