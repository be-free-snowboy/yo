/**
 * Haptic feedback as a port (YO_ARCHITECTURE.md §1.2, DIP). `@yo/ui` never imports a
 * platform haptics module; the app plugs in an adapter (e.g. over `expo-haptics`).
 * Style names mirror UIKit / expo-haptics so adapters are one-line mappings.
 */
export type ImpactStyle = 'light' | 'medium' | 'heavy' | 'soft' | 'rigid'

export type NotificationType = 'success' | 'warning' | 'error'

export interface HapticsPort {
    /** A selection changed (segmented control, stepper, picker). */
    selection(): void | Promise<void>
    /** A physical impact (button commit, counter tick). */
    impact(style: ImpactStyle): void | Promise<void>
    /** An outcome (set complete, error). */
    notify(type: NotificationType): void | Promise<void>
}

/** Default adapter: does nothing. Used when the app provides no haptics. */
export class NoopHaptics implements HapticsPort {
    selection(): void {}

    impact(_style: ImpactStyle): void {}

    notify(_type: NotificationType): void {}
}

/**
 * Decorator that makes haptics fire-and-forget: a failing adapter (a rejected promise
 * on an unsupported device, a thrown error) must never break a press handler.
 */
export class SafeHaptics implements HapticsPort {
    constructor(private readonly inner: HapticsPort) {}

    selection(): void {
        this.run(() => this.inner.selection())
    }

    impact(style: ImpactStyle): void {
        this.run(() => this.inner.impact(style))
    }

    notify(type: NotificationType): void {
        this.run(() => this.inner.notify(type))
    }

    private run(call: () => void | Promise<void>): void {
        try {
            const result = call()
            if (result !== undefined && typeof result.catch === 'function') {
                result.catch(() => undefined)
            }
        } catch {
            // Haptics are feedback, not behaviour: swallow adapter failures.
        }
    }
}

export type HapticEvent =
    | { readonly kind: 'selection' }
    | { readonly kind: 'impact'; readonly style: ImpactStyle }
    | { readonly kind: 'notify'; readonly type: NotificationType }

/**
 * Test double that records every call in order. Exported so app tests can assert that
 * screens commit actions with feedback.
 */
export class RecordingHaptics implements HapticsPort {
    readonly events: HapticEvent[] = []

    selection(): void {
        this.events.push({ kind: 'selection' })
    }

    impact(style: ImpactStyle): void {
        this.events.push({ kind: 'impact', style })
    }

    notify(type: NotificationType): void {
        this.events.push({ kind: 'notify', type })
    }

    clear(): void {
        this.events.length = 0
    }
}
