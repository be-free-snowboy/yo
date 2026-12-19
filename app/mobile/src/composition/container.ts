import type { YoApplication } from '@yo/application'
import type { HapticsPort } from '@yo/ui'

/** Where an OAuth sign-in returned (OpenRouter PKCE callback). */
export interface SignInRedirect {
    readonly code: string
    readonly state?: string
}

/**
 * Device capabilities the screens need besides use cases: things that are UI-side by
 * nature (opening a sign-in sheet, the free disk space for "저장 공간 상태", whether a
 * pose camera exists). None of them holds a business rule.
 */
export interface DeviceServices {
    /** The pose camera can count reps on this build and device. */
    readonly cameraAvailable: boolean
    /** Opens the system sign-in sheet; `undefined` when the user closed it. */
    signIn(authorizeUrl: string): Promise<SignInRedirect | undefined>
    /** The device's IANA time zone (onboarding stores it in the profile). */
    timeZone(): string
    /** Free bytes on the device, when the platform reports it. */
    availableStorageBytes(): number | undefined
}

/** Everything the screens consume: built once by the composition root. */
export interface YoContainer {
    readonly app: YoApplication
    readonly device: DeviceServices
    readonly haptics: HapticsPort
}
