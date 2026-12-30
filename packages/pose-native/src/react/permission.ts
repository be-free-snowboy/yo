import { useCallback, useEffect, useSyncExternalStore } from 'react'
import { AppState, Linking } from 'react-native'
import { VisionCamera } from 'react-native-vision-camera'
import {
    fromVisionCameraStatus,
    type CameraPermissionDriver,
    type CameraPermissionSnapshot,
    type CameraPermissionStore,
} from '../core/camera-permission'
import { defaultCameraPermission } from '../core/pose-source'

/** The OS camera permission through VisionCamera v5's factory object. */
const visionCameraPermission: CameraPermissionDriver = {
    status: () => fromVisionCameraStatus(VisionCamera.cameraPermissionStatus),
    request: () => VisionCamera.requestCameraPermission(),
}

// Installed when this module loads (never during a render): every screen that reads
// the permission imports it through `usePoseCameraPermission`.
if (!defaultCameraPermission.installed)
    defaultCameraPermission.install(visionCameraPermission)

export interface PoseCameraPermission extends CameraPermissionSnapshot {
    /** Shows the system prompt (only while `canRequest`); resolves to "granted". */
    readonly request: () => Promise<boolean>
    /** Opens this app's page in the system Settings (after a refusal). */
    readonly openSettings: () => void
}

/**
 * The camera permission, shared by every screen and re-read whenever the app returns
 * to the foreground (e.g. from Settings). Its state is reported to the frame bus as
 * `permissionNotDetermined` / `permissionDenied`, so `usePoseCameraState().issue`
 * says why the camera is not counting.
 */
export function usePoseCameraPermission(
    store: CameraPermissionStore = defaultCameraPermission
): PoseCameraPermission {
    const snapshot = useSyncExternalStore(
        store.subscribe,
        store.getSnapshot,
        store.getSnapshot
    )
    useEffect(() => {
        store.refresh()
        const subscription = AppState.addEventListener('change', (state) => {
            if (state === 'active') store.refresh()
        })
        return () => subscription.remove()
    }, [store])
    const openSettings = useCallback(() => {
        void Linking.openSettings()
    }, [])
    return { ...snapshot, request: store.request, openSettings }
}
