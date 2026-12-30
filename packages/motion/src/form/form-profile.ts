import { Landmark as L, mirrorLandmark } from '@yo/domain'
import { NormalizedPoses, type NormalizedPose } from '../pose/body-normalizer'
import type { Posture } from '../framing/framing-assessor'

/** What the coach can correct. The words for each live in `@yo/coach`. */
export type FormIssue =
    /** The movement turned back before the target depth or height. */
    | 'depth'
    /** The trunk folds forward. */
    | 'trunk'
    /** The hips sag or pike out of the shoulder–ankle line. */
    | 'hips'
    /** The repetition was rushed. */
    | 'tempo'

/** One check on the skeleton while the movement is near its far end. */
export interface FormRule {
    readonly issue: Exclude<FormIssue, 'depth' | 'tempo'>
    /** The measured value, or `null` when its joints are not clear enough to judge. */
    readonly measure: (pose: NormalizedPose) => number | null
    /** Values above this are a fault. Already includes the model's own error. */
    readonly limit: number
    /** Left-side joints to highlight on the skeleton. */
    readonly joints: readonly number[]
}

export interface FormProfile {
    readonly posture: Posture
    /** Joints to highlight when the movement is not deep (or high) enough. */
    readonly depthJoints: readonly number[]
    /** Which way "further" goes on screen, for the arrow. */
    readonly depthDirection: 'down' | 'up'
    /**
     * A movement (from leaving rest to being back) faster than this is rushed. About half
     * the time of a whole calm repetition, whose pauses are not part of it.
     */
    readonly minTempoMs: number
    readonly rules: readonly FormRule[]
}

const DEG = 180 / Math.PI

/**
 * Forward lean of the trunk from vertical in degrees. The hips are the origin of a
 * normalized pose, so this is the direction of the shoulder midpoint.
 */
export function trunkLean(pose: NormalizedPose): number | null {
    const { x, y, visible } = NormalizedPoses
    if (!visible(pose, L.LEFT_SHOULDER) || !visible(pose, L.RIGHT_SHOULDER))
        return null
    const sx = (x(pose, L.LEFT_SHOULDER) + x(pose, L.RIGHT_SHOULDER)) / 2
    const sy = (y(pose, L.LEFT_SHOULDER) + y(pose, L.RIGHT_SHOULDER)) / 2
    if (Math.hypot(sx, sy) < 1e-6) return null
    return Math.atan2(Math.abs(sx), sy) * DEG
}

/**
 * How far the hip is out of the straight line from shoulder to ankle, in degrees
 * (0 = straight), on the side the camera sees better.
 */
export function bodyLineBreak(pose: NormalizedPose): number | null {
    const side = clearerSide(pose, [L.LEFT_SHOULDER, L.LEFT_HIP, L.LEFT_ANKLE])
    if (!side) return null
    const { x, y } = NormalizedPoses
    const [s, h, a] = side as [number, number, number]
    const ux = x(pose, s) - x(pose, h)
    const uy = y(pose, s) - y(pose, h)
    const vx = x(pose, a) - x(pose, h)
    const vy = y(pose, a) - y(pose, h)
    const n = Math.hypot(ux, uy) * Math.hypot(vx, vy)
    if (n < 1e-6) return null
    const cos = Math.max(-1, Math.min(1, (ux * vx + uy * vy) / n))
    return 180 - Math.acos(cos) * DEG
}

/** The left joints or their right counterparts, whichever are all visible and clearer. */
function clearerSide(
    pose: NormalizedPose,
    left: readonly number[]
): readonly number[] | null {
    const right = left.map(mirrorLandmark)
    const score = (joints: readonly number[]) =>
        joints.every((j) => NormalizedPoses.visible(pose, j))
            ? joints.reduce((sum, j) => sum + (pose.visibility[j] ?? 0), 0)
            : 0
    const l = score(left)
    const r = score(right)
    if (l === 0 && r === 0) return null
    return l >= r ? left : right
}

/**
 * Limits are deliberately loose; `SelfReference` finds the smaller changes within a set. Phone pose models are off by about 9–11° at the hip and
 * knee against motion capture, so a fault is only called when it is some 10–15° beyond
 * what a good repetition shows. Knee valgus and exact depth angles are left out: one
 * camera cannot judge them reliably (docs/adr/0011).
 */
const leg = [L.LEFT_HIP, L.LEFT_KNEE] as const
const trunk = (limit: number): FormRule => ({
    issue: 'trunk',
    measure: trunkLean,
    limit,
    joints: [L.LEFT_SHOULDER, L.LEFT_HIP],
})
const straightBody = (limit: number): FormRule => ({
    issue: 'hips',
    measure: bodyLineBreak,
    limit,
    joints: [L.LEFT_SHOULDER, L.LEFT_HIP, L.LEFT_ANKLE],
})

const GENERIC: FormProfile = {
    posture: 'standing',
    depthJoints: [],
    depthDirection: 'down',
    minTempoMs: 0,
    rules: [],
}

const PROFILES: Readonly<Record<string, FormProfile>> = {
    'step-up': {
        posture: 'standing',
        depthJoints: leg,
        depthDirection: 'up',
        minTempoMs: 750,
        rules: [trunk(45)],
    },
    'sit-to-stand': {
        posture: 'standing',
        depthJoints: leg,
        depthDirection: 'down',
        minTempoMs: 1000,
        rules: [],
    },
    squat: {
        posture: 'standing',
        depthJoints: leg,
        depthDirection: 'down',
        minTempoMs: 900,
        rules: [trunk(58)],
    },
    'reverse-lunge': {
        posture: 'standing',
        depthJoints: leg,
        depthDirection: 'down',
        minTempoMs: 1000,
        rules: [trunk(40)],
    },
    'wall-push-up': {
        posture: 'standing',
        depthJoints: [L.LEFT_SHOULDER, L.LEFT_ELBOW],
        depthDirection: 'down',
        minTempoMs: 750,
        rules: [straightBody(28)],
    },
    'incline-push-up': {
        posture: 'floor',
        depthJoints: [L.LEFT_SHOULDER, L.LEFT_ELBOW],
        depthDirection: 'down',
        minTempoMs: 750,
        rules: [straightBody(28)],
    },
    'push-up': {
        posture: 'floor',
        depthJoints: [L.LEFT_SHOULDER, L.LEFT_ELBOW],
        depthDirection: 'down',
        minTempoMs: 700,
        rules: [straightBody(28)],
    },
    'glute-bridge': {
        posture: 'floor',
        depthJoints: [L.LEFT_SHOULDER, L.LEFT_HIP, L.LEFT_KNEE],
        depthDirection: 'up',
        minTempoMs: 900,
        rules: [],
    },
    'calf-raise': {
        posture: 'standing',
        depthJoints: [L.LEFT_KNEE, L.LEFT_ANKLE],
        depthDirection: 'up',
        minTempoMs: 450,
        rules: [],
    },
}

/**
 * The profile of a library exercise (`ex.squat` or `squat`). The user's own exercises get
 * the generic one: they are counted and framed, but the app does not know good form for
 * a movement it was only shown once.
 */
export function formProfileFor(exerciseId: string): FormProfile {
    const key = exerciseId.startsWith('ex.') ? exerciseId.slice(3) : exerciseId
    return Object.hasOwn(PROFILES, key)
        ? (PROFILES[key] as FormProfile)
        : GENERIC
}
