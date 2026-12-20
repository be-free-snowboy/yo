import type { HybridObject } from 'react-native-nitro-modules'
import type { Frame } from 'react-native-vision-camera'

/**
 * The native pose frame-processor plugin: MediaPipe Pose Landmarker Lite behind a
 * Nitro HybridObject, called from a VisionCamera v5 frame worklet.
 *
 * Plugin pattern (a HybridObject method taking a `Frame`, created with
 * `NitroModules.createHybridObject` and called inside `useFrameOutput`'s `onFrame`):
 * https://visioncamera.margelo.com/docs/native-frame-processor-plugins
 *
 * Every method returns a compact number array in the raw format documented in
 * `src/core/raw-frame.ts` (header + 33 × [x, y, z, visibility]). Pixels never leave
 * native code: only these numbers cross into JavaScript (invariant 1).
 */
export interface PoseLandmarkerPlugin extends HybridObject<{
    ios: 'swift'
    android: 'kotlin'
}> {
    /**
     * Runs the landmarker synchronously on `frame` (MediaPipe running mode VIDEO) and
     * returns the raw result. Never throws: failures come back as a status code.
     * Does not dispose `frame`; the caller does.
     */
    detect(frame: Frame): number[]
    /**
     * Loads the model if it is not loaded yet and returns a header-only raw result
     * whose status says whether the landmarker is ready. Never throws.
     */
    prepare(): number[]
    /** Releases the landmarker (it is created again on the next `prepare`/`detect`). */
    close(): void
}
