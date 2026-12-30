/**
 * The single import point of the camera and pose module (`@yo/pose-native`, ADR 0010).
 * Every screen and the composition root import the camera only through this module:
 * the preview view, and the camera's permission and state for the run screen's prompt.
 */
export {
    createPoseSource,
    defaultPoseBus as poseFrames,
    PoseCameraView,
    usePoseCameraPermission,
    usePoseCameraState,
    type PoseCameraPermission,
    type PoseIssue,
} from '@yo/pose-native'

/**
 * Workouts count with the camera on every build that ships the pose module. A device
 * whose camera delivers nothing (no front camera, missing model) is caught by the 10 Hz
 * gate, which falls back to tap counting with a voice notice (P3: never silently wrong),
 * and the run screen says why. Camera access is asked for in front of the run screen
 * when a camera set starts without it (the workout waits meanwhile).
 */
export const isPoseCameraAvailable = (): boolean => true
