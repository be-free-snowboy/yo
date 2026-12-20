import type { PoseSource } from '@yo/application'
import type { PoseFrame } from '@yo/motion'
import { CameraPermissionStore } from './camera-permission'
import { PoseFrameBus } from './frame-bus'

/**
 * The bus shared by `createPoseSource()` and `<PoseCameraView />` when neither is
 * given another one: the app creates one source and mounts one camera view.
 */
export const defaultPoseBus = new PoseFrameBus()

/**
 * The camera permission shared by every screen, reporting to `defaultPoseBus`. The
 * React layer installs the VisionCamera driver on first use (`usePoseCameraPermission`).
 */
export const defaultCameraPermission = new CameraPermissionStore(defaultPoseBus)

export interface PoseSourceOptions {
    /** The bus to attach to (default: `defaultPoseBus`, which `PoseCameraView` feeds). */
    readonly bus?: PoseFrameBus
}

/** A `PoseSource` that also tells the UI whether it is running. */
export interface PoseSourceHandle extends PoseSource {
    /** True between `start` and `stop` (and false once another source took over). */
    readonly isRunning: boolean
}

/**
 * Creates the application's `PoseSource` port implementation (`@yo/application`).
 *
 * `start` makes this source the bus's only subscriber; while it is, the mounted
 * `PoseCameraView` keeps the camera active and runs pose inference on its frames.
 * `stop` ends that, so a rest phase costs no inference (thermal budget, §3). Both are
 * idempotent and resolve immediately: the camera starts asynchronously, and a camera
 * that never delivers is caught by the 10 Hz gate rather than by blocking here.
 */
export function createPoseSource(
    options: PoseSourceOptions = {}
): PoseSourceHandle {
    const bus = options.bus ?? defaultPoseBus
    const handle: PoseSourceHandle = {
        get isRunning(): boolean {
            return bus.isAttached(handle)
        },
        start(onFrame: (frame: PoseFrame) => void): Promise<void> {
            bus.attach(handle, onFrame)
            return Promise.resolve()
        },
        stop(): Promise<void> {
            bus.detach(handle)
            return Promise.resolve()
        },
    }
    return handle
}
