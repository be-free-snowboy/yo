import type { PoseFrame } from '@yo/motion'

/**
 * How the camera behind a started source is doing. A camera that is starting, resting
 * behind a lock screen or being restarted is not a slow camera, and must not be judged
 * as one.
 */
export type PoseSourceStatus =
    /** Opening; no pose has been read yet. */
    | 'starting'
    /** Poses arrive. */
    | 'streaming'
    /** The system took the camera for now (background, a call); it comes back by itself. */
    | 'suspended'
    /** It stopped working and is being restarted. */
    | 'recovering'
    /** Restarting did not help. */
    | 'failed'

/**
 * Pose landmarks from the camera (native MediaPipe module). Only normalized skeleton
 * frames cross this port: video never reaches the application (invariant 1).
 */
export interface PoseSource {
    /**
     * Starts delivering frames to `onFrame` until `stop`. `onStatus` is told the camera's
     * state at once and after every change; a source that cannot know it never calls it.
     */
    start(
        onFrame: (frame: PoseFrame) => void,
        onStatus?: (status: PoseSourceStatus) => void
    ): Promise<void>
    stop(): Promise<void>
    /** Tries a failed camera again (the user asked). */
    retry?(): void
}
