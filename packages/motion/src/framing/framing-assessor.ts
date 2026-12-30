import { Landmark as L, mirrorLandmark } from '@yo/domain'
import {
    MIN_VISIBILITY,
    effectiveVisibility,
    isCompleteFrame,
    type PoseFrame,
} from '../pose/pose-frame'

/** How the body lies in the picture: standing movements or movements on the floor. */
export type Posture = 'standing' | 'floor'

/**
 * The one thing to fix before the camera can coach, most blocking first. Left and right
 * are the user's own: the phone faces them, so its picture is not mirrored here.
 */
export type FramingIssue =
    | 'noPerson'
    | 'tooClose'
    | 'headOut'
    | 'feetOut'
    | 'moveLeft'
    | 'moveRight'
    | 'tooFar'
    /** The body is in the picture but its joints are not clear (dark, backlit, baggy). */
    | 'unclear'

export interface BodyBox {
    readonly left: number
    readonly top: number
    readonly right: number
    readonly bottom: number
}

export interface FramingReading {
    readonly issue: FramingIssue | null
    /** Image-normalized box around the visible joints (`null` without a person). */
    readonly box: BodyBox | null
}

export interface FramingOptions {
    /** A joint this close to the picture's edge counts as cut off. */
    readonly edge: number
    /** Longest body extent (of the picture's matching side) that is still too small. */
    readonly minExtent: number
    /** Body height above which there is no room to move. */
    readonly maxExtent: number
    /** The body's centre must stay this far from the left and right edges. */
    readonly sideMargin: number
}

export const FRAMING_DEFAULTS: FramingOptions = {
    edge: 0.015,
    minExtent: 0.38,
    maxExtent: 0.93,
    sideMargin: 0.24,
}

const BODY = [
    L.LEFT_SHOULDER,
    L.LEFT_ELBOW,
    L.LEFT_WRIST,
    L.LEFT_HIP,
    L.LEFT_KNEE,
    L.LEFT_ANKLE,
    L.LEFT_HEEL,
] as const

/** Leg length in torso lengths, on the short side: feet are at least this far down. */
const LEG_IN_TORSOS = 1.6

interface Joint {
    readonly x: number
    readonly y: number
    readonly visibility: number
}

/**
 * Reads whether the whole body can be coached from here, and if not, the single most
 * useful instruction. Side views hide the far half of the body, so each joint is taken
 * from whichever side the model sees better.
 */
export class FramingAssessor {
    private readonly options: FramingOptions

    constructor(
        private readonly posture: Posture = 'standing',
        options: Partial<FramingOptions> = {}
    ) {
        this.options = { ...FRAMING_DEFAULTS, ...options }
    }

    assess(frame: PoseFrame): FramingReading {
        if (!isCompleteFrame(frame)) return { issue: 'noPerson', box: null }
        const joint = (left: number): Joint => {
            const a = frame.landmarks[left]
            const b = frame.landmarks[mirrorLandmark(left)]
            const va = effectiveVisibility(a)
            const vb = effectiveVisibility(b)
            const p = va >= vb ? a : b
            return {
                x: p?.x ?? 0,
                y: p?.y ?? 0,
                visibility: Math.max(va, vb),
            }
        }
        const shoulder = joint(L.LEFT_SHOULDER)
        const hip = joint(L.LEFT_HIP)
        if (
            shoulder.visibility < MIN_VISIBILITY &&
            hip.visibility < MIN_VISIBILITY
        )
            return { issue: 'noPerson', box: null }

        const nose = frame.landmarks[L.NOSE]
        const head: Joint = {
            x: nose?.x ?? 0,
            y: nose?.y ?? 0,
            visibility: effectiveVisibility(nose),
        }
        const knee = joint(L.LEFT_KNEE)
        const ankle = joint(L.LEFT_ANKLE)
        const seen = [head, ...BODY.map(joint)].filter(
            (j) => j.visibility >= MIN_VISIBILITY && this.inside(j)
        )
        const box = boxOf(seen)
        const issue =
            this.posture === 'standing'
                ? this.standing(head, shoulder, hip, knee, ankle, box)
                : this.floor(shoulder, hip, knee, ankle, box)
        return { issue, box }
    }

    private standing(
        head: Joint,
        shoulder: Joint,
        hip: Joint,
        knee: Joint,
        ankle: Joint,
        box: BodyBox | null
    ): FramingIssue | null {
        if (!box) return 'noPerson'
        // Shoulders below the hips while getting ready: the model reads the body upside
        // down, which it does with real people now and then (experiments/pose-feasibility).
        if (
            shoulder.visibility >= MIN_VISIBILITY &&
            hip.visibility >= MIN_VISIBILITY &&
            shoulder.y > hip.y
        )
            return 'unclear'
        // For cut-off feet the model reports a guess it barely believes, sometimes even
        // inside the picture. The trunk then tells whether legs could fit below it.
        const torso = Math.abs(hip.y - shoulder.y)
        const noRoomForLegs =
            ankle.visibility < MIN_VISIBILITY &&
            hip.y + LEG_IN_TORSOS * torso > 1 - 2 * this.options.edge
        const feetOut = this.below(ankle) || this.below(knee) || noRoomForLegs
        const headOut = head.y < this.options.edge
        if (headOut && (feetOut || this.below(hip))) return 'tooClose'
        const side = this.sideways(box)
        if (feetOut) return 'feetOut'
        if (headOut) return 'headOut'
        if (side) return side
        const height = box.bottom - box.top
        if (
            head.visibility < MIN_VISIBILITY ||
            hip.visibility < MIN_VISIBILITY ||
            knee.visibility < MIN_VISIBILITY ||
            ankle.visibility < MIN_VISIBILITY
        )
            return 'unclear'
        if (height > this.options.maxExtent) return 'tooClose'
        if (height < this.options.minExtent) return 'tooFar'
        return null
    }

    private floor(
        shoulder: Joint,
        hip: Joint,
        knee: Joint,
        ankle: Joint,
        box: BodyBox | null
    ): FramingIssue | null {
        if (!box) return 'noPerson'
        const cut = [shoulder, hip, knee, ankle].filter(
            (j) => !this.inside(j) && j.visibility > 0
        )
        const left = cut.some((j) => j.x < 0.5)
        const right = cut.some((j) => j.x >= 0.5)
        if (left && right) return 'tooClose'
        // The picture's left is the user's right: a body cut on the left moves left.
        if (left) return 'moveLeft'
        if (right) return 'moveRight'
        if ([shoulder, hip, knee].some((j) => j.visibility < MIN_VISIBILITY))
            return 'unclear'
        if (box.right - box.left < this.options.minExtent) return 'tooFar'
        return null
    }

    private sideways(box: BodyBox): FramingIssue | null {
        const centre = (box.left + box.right) / 2
        if (centre < this.options.sideMargin) return 'moveLeft'
        if (centre > 1 - this.options.sideMargin) return 'moveRight'
        return null
    }

    private inside(j: Joint): boolean {
        const { edge } = this.options
        return j.x >= edge && j.x <= 1 - edge && j.y >= edge && j.y <= 1 - edge
    }

    private below(j: Joint): boolean {
        return j.y > 1 - this.options.edge
    }
}

function boxOf(joints: readonly Joint[]): BodyBox | null {
    if (joints.length === 0) return null
    const xs = joints.map((j) => j.x)
    const ys = joints.map((j) => j.y)
    return {
        left: Math.min(...xs),
        top: Math.min(...ys),
        right: Math.max(...xs),
        bottom: Math.max(...ys),
    }
}
