import { useCallback, useEffect, useMemo, useState } from 'react'
import {
    AppState,
    Pressable,
    StyleSheet,
    Text,
    View,
    type StyleProp,
    type ViewStyle,
} from 'react-native'
import {
    Camera,
    CommonResolutions,
    useFrameOutput,
    type Frame,
    type InterruptionReason,
} from 'react-native-vision-camera'
import { scheduleOnRN } from 'react-native-worklets'
import { defaultPoseBus } from '../core/pose-source'
import { readinessFromRaw } from '../core/pose-issue'
import { describePoseIssue, POSE_CAMERA_TEXT } from '../core/strings'
import { usePoseCameraState } from './hooks'
import { usePoseCameraPermission } from './permission'
import { getPosePlugin } from './pose-plugin'

export interface PoseCameraViewProps {
    readonly style?: StyleProp<ViewStyle>
    readonly testID?: string
}

const bus = defaultPoseBus

/** Frames are dropped on purpose while one is in flight; no console noise for it. */
function ignoreDroppedFrame(): void {}

/** Hands a native result to the frame bus on the React Native thread. */
function deliver(raw: number[], session: number): void {
    bus.publish(raw, session)
}

/**
 * The front camera that feeds `createPoseSource()`.
 *
 * Mount it on the camera-workout screen. The camera is active, and the pose plugin
 * runs on its frames, only while a pose source is started — the application stops
 * the source in rest phases, so inference pauses there (thermal budget, §3). Each
 * result is delivered to the started source through the default frame bus.
 *
 * Only skeleton numbers leave the native plugin; frames are disposed right after
 * inference and never stored or sent anywhere (invariant 1).
 *
 * Frame output setup (`useFrameOutput`, `onFrame` worklet, `frame.dispose()`,
 * `dropFramesWhileBusy`, `enablePhysicalBufferRotation`, `pixelFormat`):
 * https://visioncamera.margelo.com/docs/frame-output and the option docs in
 * react-native-vision-camera 5.2.5 `CameraFrameOutput.nitro.ts`. Delivery to the
 * React Native runtime uses `scheduleOnRN` from react-native-worklets:
 * https://docs.swmansion.com/react-native-worklets/docs/threading/scheduleOnRN
 */
export function PoseCameraView({ style, testID }: PoseCameraViewProps) {
    const { running, session, issue } = usePoseCameraState(bus)
    // Shared with the app's own prompt; reports the permission issues to the bus.
    const permission = usePoseCameraPermission()
    const appActive = useAppActive()
    const [cameraFailed, setCameraFailed] = useState(false)
    const plugin = useMemo(getPosePlugin, [])

    // A camera that failed is tried again when the next set starts.
    useEffect(() => {
        if (running) setCameraFailed(false)
    }, [running, session])

    // Report plugin problems to the bus (the app shows them too).
    useEffect(() => {
        if (!plugin) {
            bus.reportIssue('pluginUnavailable')
            return
        }
        // Loads the model before the first set, so a missing model shows up early.
        const readiness = readinessFromRaw(plugin.prepare())
        if (readiness) bus.reportIssue(readiness)
    }, [plugin])

    const onFrame = useCallback(
        (frame: Frame): void => {
            'worklet'
            let raw: number[] | undefined
            try {
                raw = plugin?.detect(frame)
            } finally {
                frame.dispose()
            }
            if (raw) scheduleOnRN(deliver, raw, session)
        },
        [plugin, session]
    )

    const frameOutput = useFrameOutput({
        // MediaPipe reads 8-bit RGB(A): BGRA on iOS, RGBA → ARGB_8888 bitmap on Android.
        pixelFormat: 'rgb',
        // The landmarker works at 256 × 256; VGA keeps conversion cheap.
        targetResolution: CommonResolutions.VGA_4_3,
        // Upright buffers, so the landmarker sees the person standing up.
        enablePhysicalBufferRotation: true,
        // Drop frames while one is in flight instead of queueing them.
        dropFramesWhileBusy: true,
        onFrameDropped: ignoreDroppedFrame,
        ...(plugin ? { onFrame } : {}),
    })
    const outputs = useMemo(() => [frameOutput], [frameOutput])

    const onError = useCallback(() => {
        setCameraFailed(true)
        bus.reportIssue('cameraUnavailable')
    }, [])
    const onStarted = useCallback(() => {
        setCameraFailed(false)
        bus.clearIssue('cameraUnavailable')
    }, [])
    // An interruption (another app has the camera, system pressure) keeps the camera
    // mounted so it resumes by itself; going to the background is not a problem.
    const onInterruptionStarted = useCallback((reason: InterruptionReason) => {
        if (reason !== 'video-device-not-available-in-background')
            bus.reportIssue('cameraUnavailable')
    }, [])
    const onInterruptionEnded = useCallback(() => {
        bus.clearIssue('cameraUnavailable')
    }, [])

    const containerStyle = [styles.container, style]
    if (permission.status !== 'granted') {
        return (
            <View style={containerStyle} testID={testID}>
                <PermissionPrompt
                    canRequest={permission.canRequest}
                    onRequest={permission.request}
                    onOpenSettings={permission.openSettings}
                />
            </View>
        )
    }
    if (!plugin || cameraFailed) {
        return (
            <View style={containerStyle} testID={testID}>
                <Unavailable
                    detail={describePoseIssue(
                        plugin ? 'cameraUnavailable' : 'pluginUnavailable'
                    )}
                />
            </View>
        )
    }
    return (
        <View style={containerStyle} testID={testID}>
            {/* Selfie view: frames stay unmirrored for the landmarker; only the preview flips. */}
            <View style={styles.mirror}>
                <Camera
                    style={StyleSheet.absoluteFill}
                    device="front"
                    mirrorMode="off"
                    resizeMode="contain"
                    isActive={running && appActive}
                    outputs={outputs}
                    onError={onError}
                    onStarted={onStarted}
                    onInterruptionStarted={onInterruptionStarted}
                    onInterruptionEnded={onInterruptionEnded}
                />
            </View>
            {issue &&
            issue !== 'permissionDenied' &&
            issue !== 'permissionNotDetermined' ? (
                <View style={styles.banner} pointerEvents="none">
                    <Text style={styles.bannerText}>
                        {describePoseIssue(issue)}
                    </Text>
                </View>
            ) : null}
        </View>
    )
}

function useAppActive(): boolean {
    const [active, setActive] = useState(AppState.currentState === 'active')
    useEffect(() => {
        const subscription = AppState.addEventListener('change', (state) =>
            setActive(state === 'active')
        )
        return () => subscription.remove()
    }, [])
    return active
}

function PermissionPrompt({
    canRequest,
    onRequest,
    onOpenSettings,
}: {
    readonly canRequest: boolean
    readonly onRequest: () => Promise<boolean>
    readonly onOpenSettings: () => void
}) {
    const onPress = useCallback(() => {
        if (canRequest) void onRequest()
        else onOpenSettings()
    }, [canRequest, onRequest, onOpenSettings])
    return (
        <View style={styles.panel}>
            <Text style={styles.title}>{POSE_CAMERA_TEXT.permissionTitle}</Text>
            <Text style={styles.body}>
                {POSE_CAMERA_TEXT.permissionRationale}
            </Text>
            <Pressable
                accessibilityRole="button"
                onPress={onPress}
                style={styles.button}
            >
                <Text style={styles.buttonText}>
                    {canRequest
                        ? POSE_CAMERA_TEXT.permissionAllow
                        : POSE_CAMERA_TEXT.permissionOpenSettings}
                </Text>
            </Pressable>
        </View>
    )
}

function Unavailable({ detail }: { readonly detail: string }) {
    return (
        <View style={styles.panel} accessibilityRole="alert">
            <Text style={styles.title}>
                {POSE_CAMERA_TEXT.unavailableTitle}
            </Text>
            <Text style={styles.body}>{detail}</Text>
            <Text style={styles.body}>{POSE_CAMERA_TEXT.unavailableHint}</Text>
        </View>
    )
}

const styles = StyleSheet.create({
    container: { backgroundColor: '#000000', overflow: 'hidden' },
    mirror: { flex: 1, transform: [{ scaleX: -1 }] },
    panel: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        gap: 16,
        padding: 32,
    },
    title: {
        color: '#FFFFFF',
        fontSize: 24,
        fontWeight: '700',
        textAlign: 'center',
    },
    body: {
        color: '#EBEBF5',
        fontSize: 17,
        lineHeight: 24,
        textAlign: 'center',
    },
    button: {
        minHeight: 64,
        minWidth: 200,
        borderRadius: 32,
        paddingHorizontal: 28,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#92E82A',
    },
    buttonText: { color: '#000000', fontSize: 19, fontWeight: '700' },
    banner: {
        position: 'absolute',
        left: 16,
        right: 16,
        bottom: 24,
        borderRadius: 16,
        padding: 16,
        backgroundColor: 'rgba(28, 28, 30, 0.9)',
    },
    bannerText: { color: '#FFFFFF', fontSize: 17, textAlign: 'center' },
})
