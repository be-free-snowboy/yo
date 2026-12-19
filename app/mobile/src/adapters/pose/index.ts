/**
 * The single import point of the camera and pose module (`@yo/pose-native`, ADR 0010).
 * Every screen and the composition root import the camera only through this module.
 */
export { createPoseSource, PoseCameraView } from '@yo/pose-native'

/**
 * Workouts count with the camera on every build that ships the pose module. A device
 * whose camera delivers nothing (no permission, no front camera, missing model) is caught
 * by the 10 Hz gate, which falls back to tap counting with a voice notice (P3: never
 * silently wrong), and the camera view shows why.
 */
export const isPoseCameraAvailable = (): boolean => true
