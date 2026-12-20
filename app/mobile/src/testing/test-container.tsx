import type { YoContainer, SignInRedirect } from '../composition/container'
import { YoProvider } from '../composition/YoProvider'
import {
    createTestApplication,
    type TestApplicationOptions,
} from '@yo/application/testing'
import { RecordingHaptics } from '@yo/ui'
import type { ComponentType, ReactNode } from 'react'
import { SafeAreaProvider } from 'react-native-safe-area-context'

/** Device services a test controls: camera presence and the sign-in sheet's answer. */
export class FakeDevice {
    cameraAvailable = false
    signInAnswer: SignInRedirect | undefined
    readonly signInUrls: string[] = []

    async signIn(url: string): Promise<SignInRedirect | undefined> {
        this.signInUrls.push(url)
        return this.signInAnswer
    }

    timeZone(): string {
        return 'Asia/Seoul'
    }

    availableStorageBytes(): number | undefined {
        return 12_500_000_000
    }
}

/**
 * The app's container over `createTestApplication` — real use cases on in-memory
 * repositories with recording fakes for every device port — exactly the wiring of the
 * composition root, so screen tests exercise real behaviour.
 */
export function createTestContainer(options: TestApplicationOptions = {}) {
    const t = createTestApplication(options)
    const haptics = new RecordingHaptics()
    const device = new FakeDevice()
    const container: YoContainer = {
        app: t.app,
        haptics,
        device: {
            get cameraAvailable() {
                return device.cameraAvailable
            },
            signIn: (url) => device.signIn(url),
            timeZone: () => device.timeZone(),
            availableStorageBytes: () => device.availableStorageBytes(),
        },
    }
    return { ...t, container, haptics, device }
}

export type TestContainer = ReturnType<typeof createTestContainer>

/** Wraps rendered screens in the providers the root layout installs. */
export function providersFor(
    t: TestContainer
): ComponentType<{ children: ReactNode }> {
    return function Providers({ children }: { children: ReactNode }) {
        return (
            <SafeAreaProvider
                initialMetrics={{
                    frame: { x: 0, y: 0, width: 390, height: 844 },
                    insets: { top: 47, right: 0, bottom: 34, left: 0 },
                }}
            >
                <YoProvider container={t.container} reduceMotion>
                    {children}
                </YoProvider>
            </SafeAreaProvider>
        )
    }
}
