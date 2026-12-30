import type { HapticsPort, ImpactStyle } from '../haptics/HapticsPort'

/** Which feedback a control gives when it commits. */
export type HapticFeedback = ImpactStyle | 'selection' | 'none'

export function triggerHaptic(
    port: HapticsPort,
    feedback: HapticFeedback
): void {
    if (feedback === 'none') return
    if (feedback === 'selection') {
        void port.selection()
        return
    }
    void port.impact(feedback)
}
