import { useSyncExternalStore } from 'react'
import type { PoseBusSnapshot, PoseFrameBus } from '../core/frame-bus'
import { defaultPoseBus } from '../core/pose-source'

/** The camera's running state and current issue, re-rendering on change. */
export function usePoseCameraState(
    bus: PoseFrameBus = defaultPoseBus
): PoseBusSnapshot {
    return useSyncExternalStore(bus.subscribe, bus.getSnapshot, bus.getSnapshot)
}

/** True while a pose source is started (the camera and inference run). */
export function usePoseSourceRunning(
    bus: PoseFrameBus = defaultPoseBus
): boolean {
    return usePoseCameraState(bus).running
}
