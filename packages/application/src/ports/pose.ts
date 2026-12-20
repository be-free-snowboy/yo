import type { PoseFrame } from '@yo/motion'

/**
 * Pose landmarks from the camera (native MediaPipe module). Only normalized skeleton
 * frames cross this port: video never reaches the application (invariant 1).
 */
export interface PoseSource {
    /** Starts delivering frames to `onFrame` until `stop`. */
    start(onFrame: (frame: PoseFrame) => void): Promise<void>
    stop(): Promise<void>
}
