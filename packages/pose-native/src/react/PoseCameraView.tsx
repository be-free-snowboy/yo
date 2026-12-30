import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react'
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
} from 'react-native-vision-camera'
import { scheduleOnRN } from 'react-native-worklets'
import { defaultCameraSupervisor, defaultPoseBus } from '../core/pose-source'
import { describePoseIssue, POSE_CAMERA_TEXT } from '../core/strings'
import { usePoseCameraState } from './hooks'
import { usePoseCameraPermission } from './permission'
import { getPosePlugin } from './pose-plugin'

export interface PoseCameraViewProps {
    readonly style?: StyleProp<ViewStyle>
    readonly testID?: string
    /**
     * Keep the camera open although no pose source is started: before the first set and in
     * the rests of a camera workout. Opening it takes a second or two, and doing that in
     * every set was the moment it could fail.
     */
    readonly warm?: boolean
}

const bus = defaultPoseBus
const supervisor = defaultCameraSupervisor

/** How often start timeouts, frozen streams and restart waits are checked. */
const SUPERVISE_MS = 250

/** Frames are dropped on purpose while one is in flight; no console noise for it. */
function ignoreDroppedFrame(): void {}

/** Hands a native result to the frame bus on the React Native thread. */
function deliver(raw: number[], session: number): void {
    supervisor.onFrame(Date.now())
    bus.publish(raw, session)
}

/**
 * The front camera that feeds `createPoseSource()`.
 *
 * Mount it once for the whole camera workout. The pose plugin runs on its frames only
 * while a pose source is started — the application stops the source in rest phases, so
 * inference pauses there (thermal budget, §3) — while `warm` keeps the camera itself open.
 * `CameraSupervisor` decides when the session is active and when it is built again after
 * an error or a frozen stream; its status reaches the application through the frame bus.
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
export function PoseCameraView({
    style,
    testID,
    warm = false,
}: PoseCameraViewProps) {
    const { running, session, issue } = usePoseCameraState(bus)
    // Shared with the app's own prompt; reports the permission issues to the bus.
    const permission = usePoseCameraPermission()
    const plugin = useMemo(getPosePlugin, [])
    const plan = useSyncExternalStore(
        supervisor.subscribe,
        supervisor.getPlan,
        supervisor.getPlan
    )
    const wanted =
        (running || warm) && plugin !== null && permission.status === 'granted'

    useEffect(() => {
        supervisor.setWanted(wanted, Date.now())
    }, [wanted])
    useEffect(() => () => supervisor.setWanted(false, Date.now()), [])
    useEffect(() => {
        supervisor.setAnalysing(running, Date.now())
    }, [running, session])
    useEffect(() => {
        // `inactive` (a banner, the control centre) does not take the camera away.
        const apply = (state: string | null | undefined) =>
            supervisor.setForeground(state !== 'background', Date.now())
        apply(AppState.currentState)
        const subscription = AppState.addEventListener('change', apply)
        return () => subscription.remove()
    }, [])
    useEffect(() => {
        if (!wanted) return
        const timer = setInterval(
            () => supervisor.tick(Date.now()),
            SUPERVISE_MS
        )
        return () => clearInterval(timer)
    }, [wanted])
    useEffect(() => {
        if (!running || !wanted) return
        bus.reportStatus(plan.status)
        if (plan.status === 'failed') bus.reportIssue('cameraUnavailable')
        else if (plan.status === 'streaming')
            bus.clearIssue('cameraUnavailable')
    }, [plan.status, running, session, wanted])

    // The model itself loads with the first frame, off the UI's thread.
    useEffect(() => {
        if (!plugin) bus.reportIssue('pluginUnavailable')
    }, [plugin])

    const onFrame = useCallback(
        (frame: Frame): void => {
            'worklet'
            let raw: number[] | undefined
            try {
                if (running) raw = plugin?.detect(frame)
            } finally {
                frame.dispose()
            }
            if (raw) scheduleOnRN(deliver, raw, session)
        },
        [plugin, running, session]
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
        // iOS 26 may start this output later than the preview; the coach needs it at once.
        allowDeferredStart: false,
        onFrameDropped: ignoreDroppedFrame,
        ...(plugin ? { onFrame } : {}),
    })
    const outputs = useMemo(() => [frameOutput], [frameOutput])

    const onError = useCallback(() => supervisor.onError(Date.now()), [])
    const onStarted = useCallback(() => supervisor.onStarted(Date.now()), [])
    // Another app or the system has the camera: the session resumes by itself.
    const onInterruptionStarted = useCallback(
        () => supervisor.onInterrupted(Date.now()),
        []
    )
    const onInterruptionEnded = useCallback(
        () => supervisor.onInterruptionEnded(Date.now()),
        []
    )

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
    if (!plugin || (wanted && plan.status === 'failed')) {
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
                    key={plan.generation}
                    style={StyleSheet.absoluteFill}
                    device="front"
                    mirrorMode="off"
                    resizeMode="cover"
                    // The interface is portrait: turning the phone must not turn frames.
                    orientationSource="interface"
                    isActive={plan.active}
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
