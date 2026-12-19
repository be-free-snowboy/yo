import { NitroModules } from 'react-native-nitro-modules'
import type { PoseLandmarkerPlugin } from '../specs/PoseLandmarkerPlugin.nitro'

let cached: PoseLandmarkerPlugin | null | undefined

/**
 * The native plugin, created once per JS runtime and reused for every frame (one
 * landmarker instance natively). `null` when this binary does not contain it, e.g.
 * in Expo Go instead of a development build.
 *
 * `NitroModules.createHybridObject` is how a frame-processor plugin is obtained:
 * https://visioncamera.margelo.com/docs/native-frame-processor-plugins
 */
export function getPosePlugin(): PoseLandmarkerPlugin | null {
    if (cached !== undefined) return cached
    try {
        cached = NitroModules.createHybridObject<PoseLandmarkerPlugin>(
            'PoseLandmarkerPlugin'
        )
    } catch {
        cached = null
    }
    return cached
}
