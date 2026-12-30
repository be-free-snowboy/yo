/**
 * Apple Fitness–style dark palette.
 *
 * The three ring families carry Yo's reporting semantics (YO_ARCHITECTURE.md §7):
 * volume (red, Apple "Move"), achievement (green, "Exercise"), consistency (blue,
 * "Stand"). Phase colours drive the workout screens that are read from 2–3 m away.
 */

/** A two-stop gradient used by rings (start at 12 o'clock, end at the cap). */
export interface GradientPair {
    readonly start: string
    readonly end: string
}

/** One ring family: the gradient, a solid representative and the dim track colour. */
export interface RingPalette extends GradientPair {
    /** Solid colour for small marks, legends and labels. */
    readonly solid: string
    /** Unfilled track behind the arc (the ring colour at low opacity). */
    readonly track: string
}

export type RingKind = 'volume' | 'achievement' | 'consistency'

export type WorkoutPhase = 'prepare' | 'work' | 'rest' | 'paused' | 'finished'

export type TrafficLightColor = 'green' | 'yellow' | 'red'

export type Tone = 'neutral' | 'info' | 'success' | 'warning' | 'danger'

export interface ColorTokens {
    readonly background: string
    /** Grouped surface (cards, inset lists). */
    readonly surface: string
    /** Surface placed on top of a surface (sheets, pressed rows, segmented track). */
    readonly elevated: string
    /** Third level (segmented thumb, steppers on an elevated surface). */
    readonly elevatedHigh: string
    readonly separator: string
    readonly opaqueSeparator: string
    readonly highlight: string
    readonly label: {
        readonly primary: string
        readonly secondary: string
        readonly tertiary: string
        readonly quaternary: string
    }
    /** Brand tint for primary actions. */
    readonly accent: string
    /** Text/icon colour on top of `accent`. */
    readonly onAccent: string
    readonly ring: Readonly<Record<RingKind, RingPalette>>
    readonly phase: Readonly<Record<WorkoutPhase, string>>
    readonly light: Readonly<Record<TrafficLightColor, string>>
    readonly tone: Readonly<Record<Tone, string>>
    readonly system: {
        readonly red: string
        readonly orange: string
        readonly yellow: string
        readonly green: string
        readonly blue: string
        readonly cyan: string
        readonly gray: string
    }
}

/** iOS dark-mode system colours. */
const system = Object.freeze({
    red: '#FF453A',
    orange: '#FF9F0A',
    yellow: '#FFD60A',
    green: '#30D158',
    blue: '#0A84FF',
    cyan: '#64D2FF',
    gray: '#8E8E93',
})

const ring = Object.freeze({
    volume: Object.freeze({
        start: '#E2005A',
        end: '#FA114F',
        solid: '#FA114F',
        track: 'rgba(250, 17, 79, 0.24)',
    }),
    achievement: Object.freeze({
        start: '#92E82A',
        end: '#A0FF0A',
        solid: '#92E82A',
        track: 'rgba(146, 232, 42, 0.24)',
    }),
    consistency: Object.freeze({
        start: '#00D7FF',
        end: '#1EEAEF',
        solid: '#1EEAEF',
        track: 'rgba(30, 234, 239, 0.24)',
    }),
})

export const darkColors: ColorTokens = Object.freeze({
    background: '#000000',
    surface: '#1C1C1E',
    elevated: '#2C2C2E',
    elevatedHigh: '#3A3A3C',
    separator: 'rgba(84, 84, 88, 0.6)',
    opaqueSeparator: '#38383A',
    highlight: '#3A3A3C',
    label: Object.freeze({
        primary: '#FFFFFF',
        secondary: 'rgba(235, 235, 245, 0.6)',
        tertiary: 'rgba(235, 235, 245, 0.3)',
        quaternary: 'rgba(235, 235, 245, 0.18)',
    }),
    accent: '#A0FF0A',
    onAccent: '#000000',
    ring,
    phase: Object.freeze({
        prepare: system.orange,
        work: ring.achievement.solid,
        rest: system.blue,
        paused: system.gray,
        finished: ring.achievement.solid,
    }),
    light: Object.freeze({
        green: system.green,
        yellow: system.yellow,
        red: system.red,
    }),
    tone: Object.freeze({
        neutral: system.gray,
        info: system.blue,
        success: system.green,
        warning: system.orange,
        danger: system.red,
    }),
    system,
})

/**
 * Returns `hex` (#RRGGBB) with the given alpha as an `rgba()` string. Used for tinted
 * button backgrounds and dim tracks so every tint derives from one token.
 */
export function withAlpha(hex: string, alpha: number): string {
    const match = /^#([0-9a-f]{6})$/i.exec(hex)
    if (match === null) {
        throw new RangeError(`withAlpha expects #RRGGBB, got "${hex}"`)
    }
    const value = Number.parseInt(match[1] as string, 16)
    const a = Math.min(1, Math.max(0, alpha))
    return `rgba(${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255}, ${a})`
}

/**
 * Black or white, whichever reads better on `hex` (WCAG relative luminance). Lets a
 * filled button take any tint and stay legible.
 */
export function readableOn(hex: string): '#000000' | '#FFFFFF' {
    const match = /^#([0-9a-f]{6})$/i.exec(hex)
    if (match === null) return '#FFFFFF'
    const value = Number.parseInt(match[1] as string, 16)
    const channel = (shift: number) => {
        const c = ((value >> shift) & 255) / 255
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
    }
    const luminance =
        0.2126 * channel(16) + 0.7152 * channel(8) + 0.0722 * channel(0)
    return luminance > 0.4 ? '#000000' : '#FFFFFF'
}
