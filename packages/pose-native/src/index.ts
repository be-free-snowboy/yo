/**
 * `@yo/pose-native` — on-device pose estimation for the camera rep counter
 * (YO_ARCHITECTURE.md §3, §10).
 *
 * ```tsx
 * const pose = createPoseSource()          // → createYoApplication({ pose, … })
 * <PoseCameraView style={StyleSheet.absoluteFill} />  // on the camera-workout screen
 * ```
 *
 * Only skeleton frames (`PoseFrame`) cross into JavaScript; camera video never
 * leaves the native plugin and is never stored (invariant 1).
 */
export * from './core'
export {
    PoseCameraView,
    type PoseCameraViewProps,
} from './react/PoseCameraView'
export { usePoseCameraState, usePoseSourceRunning } from './react/hooks'
export {
    usePoseCameraPermission,
    type PoseCameraPermission,
} from './react/permission'
export type { PoseLandmarkerPlugin } from './specs/PoseLandmarkerPlugin.nitro'
