import type { PoseFrameBus } from './frame-bus'
import type { PoseIssue } from './pose-issue'

/**
 * Camera access as the app sees it. `notDetermined` can still be asked for (iOS: never
 * asked; Android: asked, but not "don't ask again"); `denied` and `restricted` need
 * the system Settings.
 */
export type CameraPermissionStatus =
    | 'granted'
    | 'notDetermined'
    | 'denied'
    | 'restricted'

/** Reads and requests the OS permission (VisionCamera on devices, a fake in tests). */
export interface CameraPermissionDriver {
    status(): CameraPermissionStatus
    /** Shows the system prompt; resolves once the user answered. */
    request(): Promise<unknown>
}

export interface CameraPermissionSnapshot {
    readonly status: CameraPermissionStatus
    /** The system prompt can still be shown (otherwise only Settings can grant it). */
    readonly canRequest: boolean
}

/** VisionCamera's `PermissionStatus` → ours. */
export function fromVisionCameraStatus(raw: string): CameraPermissionStatus {
    switch (raw) {
        case 'authorized':
            return 'granted'
        case 'not-determined':
            return 'notDetermined'
        case 'restricted':
            return 'restricted'
        default:
            return 'denied'
    }
}

/** The camera issue a permission status stands for (`null` when granted). */
export function permissionIssue(
    status: CameraPermissionStatus
): PoseIssue | null {
    switch (status) {
        case 'granted':
            return null
        case 'notDetermined':
            return 'permissionNotDetermined'
        case 'denied':
        case 'restricted':
            return 'permissionDenied'
    }
}

const PERMISSION_ISSUES: readonly PoseIssue[] = [
    'permissionNotDetermined',
    'permissionDenied',
]

/**
 * One shared view of the camera permission for every screen (the run screen's prompt
 * and the camera view read the same state, so a grant in one shows in both). Each
 * change is reported to the frame bus as an issue — `permissionNotDetermined` or
 * `permissionDenied` — so the app can say why the camera is not counting. Free of
 * React Native: the driver is installed by the React layer (or a test).
 */
export class CameraPermissionStore {
    private driver: CameraPermissionDriver | undefined
    private snapshot: CameraPermissionSnapshot = {
        status: 'granted',
        canRequest: false,
    }
    private readonly listeners = new Set<() => void>()

    constructor(private readonly bus: PoseFrameBus) {}

    readonly getSnapshot = (): CameraPermissionSnapshot => this.snapshot

    readonly subscribe = (listener: () => void): (() => void) => {
        this.listeners.add(listener)
        return () => {
            this.listeners.delete(listener)
        }
    }

    get installed(): boolean {
        return this.driver !== undefined
    }

    /** Sets the driver (or removes it, with `undefined`) and reads the status. */
    install(driver: CameraPermissionDriver | undefined): void {
        this.driver = driver
        this.refresh()
    }

    /** Re-reads the OS state (on mount and whenever the app returns to the foreground). */
    readonly refresh = (): CameraPermissionSnapshot => {
        const status = this.driver?.status() ?? 'granted'
        this.set(status)
        return this.snapshot
    }

    /** Shows the system prompt when it still can; resolves to whether access is granted. */
    readonly request = async (): Promise<boolean> => {
        if (this.driver && this.snapshot.status === 'notDetermined')
            await this.driver.request()
        return this.refresh().status === 'granted'
    }

    private set(status: CameraPermissionStatus): void {
        const issue = permissionIssue(status)
        if (issue) this.bus.reportIssue(issue)
        else for (const known of PERMISSION_ISSUES) this.bus.clearIssue(known)
        if (status === this.snapshot.status) return
        this.snapshot = { status, canRequest: status === 'notDetermined' }
        for (const listener of Array.from(this.listeners)) listener()
    }
}

/** A driver whose answers a test (or a demo build) sets. */
export class ScriptedCameraPermission implements CameraPermissionDriver {
    requests = 0

    constructor(
        public current: CameraPermissionStatus = 'notDetermined',
        /** What the user answers to the system prompt. */
        public answer: 'granted' | 'denied' = 'granted'
    ) {}

    status(): CameraPermissionStatus {
        return this.current
    }

    async request(): Promise<void> {
        this.requests++
        if (this.current === 'notDetermined') this.current = this.answer
    }
}
