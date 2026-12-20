import { RawStatus } from './raw-frame'
import { toPoseFrame, type NativeIssueStatus } from './to-pose-frame'

/**
 * Why the pose camera cannot deliver frames right now. The app shows it and the
 * 10 Hz gate (`@yo/motion`) turns a camera that stays silent into tap counting with
 * a voice notice, so a problem here is never a silently wrong count.
 */
export type PoseIssue =
    /** The user refused camera access (or the OS restricts it): only Settings can grant it. */
    | 'permissionDenied'
    /** Camera access was never asked for: the system prompt can still be shown. */
    | 'permissionNotDetermined'
    /** No front camera, or the camera failed to start or was interrupted. */
    | 'cameraUnavailable'
    /** `pose_landmarker_lite.task` is not bundled (config plugin not run). */
    | 'modelMissing'
    /** MediaPipe could not create the landmarker from the bundled model. */
    | 'landmarkerUnavailable'
    /** Frames arrive in a pixel format MediaPipe cannot read. */
    | 'unsupportedFrame'
    /** MediaPipe fails on frames. */
    | 'inferenceFailed'
    /** The plugin is not linked into this binary (e.g. Expo Go, not a dev build). */
    | 'pluginUnavailable'

export function issueFromStatus(status: NativeIssueStatus): PoseIssue {
    switch (status) {
        case RawStatus.modelMissing:
            return 'modelMissing'
        case RawStatus.landmarkerUnavailable:
            return 'landmarkerUnavailable'
        case RawStatus.unsupportedFrame:
            return 'unsupportedFrame'
        case RawStatus.inferenceFailed:
            return 'inferenceFailed'
    }
}

/**
 * Reads the plugin's `prepare()` answer: `null` when the landmarker is ready, the
 * issue otherwise. An answer that is not a valid raw result means the plugin is not
 * the one this package expects.
 */
export function readinessFromRaw(raw: unknown): PoseIssue | null {
    const conversion = toPoseFrame(raw)
    switch (conversion.kind) {
        case 'issue':
            return issueFromStatus(conversion.status)
        case 'skipped':
            return null
        case 'frame':
        case 'rejected':
            return 'pluginUnavailable'
    }
}
