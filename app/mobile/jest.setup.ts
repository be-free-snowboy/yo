import { defaultCameraPermission, defaultPoseBus } from '@yo/pose-native/core'
import { setUpTests } from 'react-native-reanimated'

setUpTests()

/**
 * The camera and MediaPipe are native-only (VisionCamera v5 / Nitro). Screen tests use
 * the package's React-Native-free core (real `createPoseSource`, frame bus and camera
 * permission store) and a plain view in place of the camera preview; tests can push
 * frames through the bus and script the permission with
 * `defaultCameraPermission.install(new ScriptedCameraPermission(...))` (without a
 * driver it reads as granted).
 */
jest.mock('@yo/pose-native', () => {
    const core = jest.requireActual('@yo/pose-native/core')
    const { createElement, useEffect, useSyncExternalStore } =
        jest.requireActual('react')
    const { View } = jest.requireActual('react-native')
    const usePoseCameraState = (bus = core.defaultPoseBus) =>
        useSyncExternalStore(bus.subscribe, bus.getSnapshot, bus.getSnapshot)
    return {
        ...core,
        PoseCameraView: ({
            style,
            testID,
        }: {
            style?: unknown
            testID?: string
        }) =>
            createElement(View, {
                style,
                testID,
                accessible: true,
                accessibilityLabel: '카메라 미리보기',
            }),
        usePoseCameraState,
        usePoseSourceRunning: (bus = core.defaultPoseBus) =>
            usePoseCameraState(bus).running,
        usePoseCameraPermission: (store = core.defaultCameraPermission) => {
            const snapshot = useSyncExternalStore(
                store.subscribe,
                store.getSnapshot,
                store.getSnapshot
            )
            useEffect(() => {
                store.refresh()
            }, [store])
            return {
                ...snapshot,
                request: store.request,
                openSettings: () => undefined,
            }
        },
    }
})

afterEach(() => {
    defaultCameraPermission.install(undefined)
    defaultPoseBus.reportIssue(null)
})
