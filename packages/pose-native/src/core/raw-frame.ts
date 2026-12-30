/**
 * The raw result format of the native pose plugin (`PoseLandmarkerPlugin.detect`).
 *
 * A flat array of finite numbers, chosen because it crosses every boundary on the
 * way to JavaScript without custom serialization: Nitro returns it as `number[]`
 * (`std::vector<double>` / `[Double]` / `DoubleArray`), and react-native-worklets
 * copies it from the camera's worklet runtime to the React Native runtime with
 * `scheduleOnRN`. No pixel ever enters this array (invariant 1).
 *
 * ```
 * index  field         meaning
 * 0      version       RAW_FORMAT_VERSION (1)
 * 1      status        RawStatus
 * 2      timestampMs   wall-clock time (ms since the Unix epoch) when the native plugin
 *                      started processing the frame; the same clock as the app's
 *                      `Clock.now()`, because the 10 Hz gate mixes frame stamps with
 *                      timer ticks
 * 3      width         width in pixels of the image the landmarker saw
 * 4      height        height in pixels of the image the landmarker saw
 * 5      inferenceMs   time spent inside MediaPipe for this frame
 * 6      rotationCw    clockwise rotation (0, 90, 180 or 270 degrees) that turns the
 *                      image the landmarker saw upright
 * 7      mirrored      1 if that image is a horizontal mirror of the scene (a selfie
 *                      mirror), else 0
 * 8…     landmarks     status `pose` only: 33 × [x, y, z, visibility] in MediaPipe's
 *                      normalized image coordinates of the image the landmarker saw
 *                      (x, y ∈ [0, 1] inside the image, y down; z in units of the image
 *                      width, hip midpoint at 0; visibility ∈ [0, 1], 0 when MediaPipe
 *                      reports none)
 * ```
 *
 * Every status other than `pose` sends the 8-number header alone.
 */
export const RAW_FORMAT_VERSION = 1

/** BlazePose landmark count (MediaPipe Pose Landmarker, 33 points). */
export const POSE_LANDMARK_COUNT = 33

/** Index of each header field. */
export const RawField = {
    version: 0,
    status: 1,
    timestampMs: 2,
    width: 3,
    height: 4,
    inferenceMs: 5,
    rotationCw: 6,
    mirrored: 7,
} as const

export const RAW_HEADER_LENGTH = 8
export const RAW_VALUES_PER_LANDMARK = 4
/** Length of a `pose` result: header + 33 × 4. */
export const RAW_POSE_LENGTH =
    RAW_HEADER_LENGTH + POSE_LANDMARK_COUNT * RAW_VALUES_PER_LANDMARK

/**
 * What the native plugin did with a frame. Mirrored exactly by the Swift
 * (`RawStatus` in `ios/PoseRawResult.swift`) and Kotlin
 * (`RawStatus` in `android/.../PoseRawResult.kt`) constants.
 */
export const RawStatus = {
    /** A person was found; 33 landmarks follow the header. */
    pose: 0,
    /** Inference ran and found nobody (a real inference: it counts toward the 10 Hz gate). */
    noPose: 1,
    /** `pose_landmarker_lite.task` is not in the app bundle / assets. */
    modelMissing: 2,
    /** The model is there but MediaPipe could not create the landmarker. */
    landmarkerUnavailable: 3,
    /** The frame's pixel format or buffer cannot be fed to MediaPipe. */
    unsupportedFrame: 4,
    /** MediaPipe failed on this frame. */
    inferenceFailed: 5,
    /** Dropped because the previous frame was still in flight. */
    busy: 6,
    /** `prepare()` only: the landmarker is loaded and ready. */
    ready: 7,
} as const

export type RawStatusCode = (typeof RawStatus)[keyof typeof RawStatus]

const STATUS_CODES: ReadonlySet<number> = new Set(Object.values(RawStatus))

export function isRawStatusCode(value: number): value is RawStatusCode {
    return STATUS_CODES.has(value)
}

/** Clockwise rotations the format allows. */
export type RawRotation = 0 | 90 | 180 | 270

export function isRawRotation(value: number): value is RawRotation {
    return value === 0 || value === 90 || value === 180 || value === 270
}
