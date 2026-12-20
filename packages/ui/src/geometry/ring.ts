/**
 * Pure activity-ring geometry. Functions are Reanimated worklets so the same maths
 * drives both static rendering and UI-thread animation (`useAnimatedProps`).
 *
 * Frame of reference: arcs are drawn inside a group rotated by −90°, so angle 0 is
 * 12 o'clock and positive angles run clockwise, exactly like Apple's rings.
 */

export interface Point {
    readonly x: number
    readonly y: number
}

/** How a progress value is split into the first lap and the current overlapping lap. */
export interface RingLaps {
    /** Fill of the first lap, 0…1. */
    readonly base: number
    /** Fill of the lap drawn on top once progress exceeds 1, 0…1 (0 when ≤ 1). */
    readonly overflow: number
    /** Number of laps started (0 for no progress, 2 for 1.3). */
    readonly laps: number
}

/** Treats NaN, negative and infinite input as "no progress" / a full ring. */
export function sanitizeProgress(progress: number): number {
    'worklet'
    if (Number.isNaN(progress) || progress <= 0) return 0
    if (progress === Number.POSITIVE_INFINITY) return 1
    return progress
}

export function clamp01(value: number): number {
    'worklet'
    if (Number.isNaN(value)) return 0
    return Math.min(1, Math.max(0, value))
}

/**
 * Splits progress into laps. Beyond 100 % Apple keeps the full ring and draws the
 * extra progress as a second arc on top, starting again at 12 o'clock.
 */
export function ringLaps(progress: number): RingLaps {
    'worklet'
    const p = sanitizeProgress(progress)
    if (p === 0) return { base: 0, overflow: 0, laps: 0 }
    if (p <= 1) return { base: p, overflow: 0, laps: 1 }
    const whole = Math.floor(p)
    const fraction = p - whole
    return {
        base: 1,
        overflow: fraction === 0 ? 1 : fraction,
        laps: fraction === 0 ? whole : whole + 1,
    }
}

/** `strokeDashoffset` that reveals `fraction` of a circle whose dash equals its length. */
export function dashOffset(circumference: number, fraction: number): number {
    'worklet'
    return circumference * (1 - clamp01(fraction))
}

/** Angle (radians, clockwise from 12 o'clock) of the arc end for `fraction`. */
export function arcEndAngle(fraction: number): number {
    'worklet'
    return 2 * Math.PI * clamp01(fraction)
}

/** Point on a circle in the rotated frame (angle 0 → 12 o'clock after rotation). */
export function pointOnCircle(
    center: number,
    radius: number,
    angle: number
): Point {
    'worklet'
    return {
        x: center + radius * Math.cos(angle),
        y: center + radius * Math.sin(angle),
    }
}

/** Where the rounded end cap of an arc of `fraction` sits. */
export function endCapPoint(
    center: number,
    radius: number,
    fraction: number
): Point {
    'worklet'
    return pointOnCircle(center, radius, arcEndAngle(fraction))
}

/**
 * Where the end cap's drop shadow sits: slightly ahead of the cap along the direction
 * of travel, so the overlapping lap appears to lie on top of the first one.
 */
export function endCapShadowPoint(
    center: number,
    radius: number,
    fraction: number,
    strokeWidth: number
): Point {
    'worklet'
    const lead = radius > 0 ? (strokeWidth * 0.28) / radius : 0
    return pointOnCircle(center, radius, arcEndAngle(fraction) + lead)
}

/**
 * Measurements of one ring inside a square canvas of `size`. Immutable.
 * `inset` moves the ring towards the centre (used for concentric rings, which share
 * the canvas and the centre).
 */
export class RingGeometry {
    readonly center: number
    readonly radius: number
    readonly circumference: number

    constructor(
        readonly size: number,
        readonly strokeWidth: number,
        readonly inset: number = 0
    ) {
        const radius = (size - strokeWidth) / 2 - inset
        if (!(size > 0) || !(strokeWidth > 0) || !(radius > 0)) {
            throw new RangeError(
                `RingGeometry needs size > 0, strokeWidth > 0 and a positive radius (got size ${size}, stroke ${strokeWidth}, inset ${inset})`
            )
        }
        this.center = size / 2
        this.radius = radius
        this.circumference = 2 * Math.PI * radius
    }

    /**
     * The ring `index` levels inside this one (0 = this ring) with `gap` points
     * between rings, as in the three concentric Fitness rings.
     */
    nested(index: number, gap: number): RingGeometry {
        return new RingGeometry(
            this.size,
            this.strokeWidth,
            this.inset + index * (this.strokeWidth + gap)
        )
    }

    dashOffset(fraction: number): number {
        return dashOffset(this.circumference, fraction)
    }

    endCap(fraction: number): Point {
        return endCapPoint(this.center, this.radius, fraction)
    }

    endCapShadow(fraction: number): Point {
        return endCapShadowPoint(
            this.center,
            this.radius,
            fraction,
            this.strokeWidth
        )
    }
}

/**
 * Largest number of concentric rings of `strokeWidth` that fit in `size` with `gap`.
 * Used to validate `ActivityRings` props.
 */
export function maxNestedRings(
    size: number,
    strokeWidth: number,
    gap: number
): number {
    if (!(size > 0) || !(strokeWidth > 0)) return 0
    const step = (strokeWidth + gap) * 2
    return Math.max(0, Math.floor((size - strokeWidth * 2) / step) + 1)
}
