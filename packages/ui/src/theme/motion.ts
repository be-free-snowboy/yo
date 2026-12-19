/**
 * Motion tokens. Plain data, so the theme stays serializable; `useMotion` turns them
 * into Reanimated animations and honours Reduce Motion.
 */
export interface SpringToken {
    readonly damping: number
    readonly stiffness: number
    readonly mass: number
}

export type SpringPreset = 'snappy' | 'gentle' | 'bouncy'

export type DurationKey = 'instant' | 'fast' | 'normal' | 'slow' | 'ring'

export interface MotionTokens {
    readonly springs: Readonly<Record<SpringPreset, SpringToken>>
    readonly durations: Readonly<Record<DurationKey, number>>
    /** Scale applied while a `ScalePressable` is held. */
    readonly pressedScale: number
    /** Opacity used instead of scaling when Reduce Motion is on. */
    readonly pressedOpacity: number
}

export const motion: MotionTokens = Object.freeze({
    springs: Object.freeze({
        snappy: Object.freeze({ damping: 22, stiffness: 340, mass: 1 }),
        gentle: Object.freeze({ damping: 20, stiffness: 140, mass: 1 }),
        bouncy: Object.freeze({ damping: 11, stiffness: 220, mass: 0.9 }),
    }),
    durations: Object.freeze({
        instant: 0,
        fast: 150,
        normal: 250,
        slow: 400,
        ring: 1000,
    }),
    pressedScale: 0.96,
    pressedOpacity: 0.6,
})
