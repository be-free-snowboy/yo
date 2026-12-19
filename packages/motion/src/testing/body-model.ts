import { LANDMARK_COUNT, Landmark as L } from '@yo/domain'
import type { PosePoint } from '../pose/pose-frame'

/** Adult segment lengths in metres. */
export interface BodyDimensions {
    readonly ankleHeight: number
    readonly shin: number
    readonly thigh: number
    readonly torso: number
    readonly neck: number
    readonly upperArm: number
    readonly forearm: number
    readonly hipWidth: number
    readonly shoulderWidth: number
    readonly footLength: number
}

export const ADULT: BodyDimensions = {
    ankleHeight: 0.08,
    shin: 0.43,
    thigh: 0.45,
    torso: 0.52,
    neck: 0.24,
    upperArm: 0.3,
    forearm: 0.27,
    hipWidth: 0.25,
    shoulderWidth: 0.38,
    footLength: 0.22,
}

/** An adult whose trunk is `torso` metres (limbs scaled proportionally). */
export function bodyWithTorso(torso: number): BodyDimensions {
    const k = torso / ADULT.torso
    return Object.fromEntries(
        Object.entries(ADULT).map(([key, value]) => [key, value * k])
    ) as unknown as BodyDimensions
}

export interface Vec {
    x: number
    y: number
}

/** A sagittal-plane pose description; the model fills in every landmark. */
export interface KinematicPose {
    readonly hip: Vec
    /** Trunk lean forward from vertical, radians. */
    readonly trunkLean: number
    readonly leftAnkle: Vec
    readonly rightAnkle: Vec
    /** Shoulder flexion (arm raised forward from hanging), radians. */
    readonly leftArm: number
    readonly rightArm: number
    /** Elbow flexion, radians. */
    readonly leftElbow: number
    readonly rightElbow: number
    /** Heel lift (calf raise), metres. */
    readonly heelLift?: number
}

/**
 * Forward kinematics for a person seen from the side (facing +x). Knees are solved
 * with two-link inverse kinematics so every generated pose is anatomically coherent.
 */
export class BodyModel {
    constructor(readonly dims: BodyDimensions = ADULT) {}

    /** Hip height when standing with nearly straight legs. */
    standingHipHeight(): number {
        return (
            this.dims.ankleHeight + (this.dims.shin + this.dims.thigh) * 0.985
        )
    }

    /** World-space joints (x forward, y up, z toward the camera = subject's left). */
    joints(pose: KinematicPose): { x: number; y: number; z: number }[] {
        const d = this.dims
        const out = Array.from({ length: LANDMARK_COUNT }, () => ({
            x: 0,
            y: 0,
            z: 0,
        }))
        const set = (i: number, p: Vec, z: number) => {
            out[i] = { x: p.x, y: p.y, z }
        }
        const zl = d.hipWidth / 2
        const zs = d.shoulderWidth / 2
        const lift = pose.heelLift ?? 0

        set(L.LEFT_HIP, pose.hip, zl)
        set(L.RIGHT_HIP, pose.hip, -zl)
        for (const [ankle, knee, heel, toe, hipIdx, z, a] of [
            [
                L.LEFT_ANKLE,
                L.LEFT_KNEE,
                L.LEFT_HEEL,
                L.LEFT_FOOT_INDEX,
                L.LEFT_HIP,
                zl,
                pose.leftAnkle,
            ],
            [
                L.RIGHT_ANKLE,
                L.RIGHT_KNEE,
                L.RIGHT_HEEL,
                L.RIGHT_FOOT_INDEX,
                L.RIGHT_HIP,
                -zl,
                pose.rightAnkle,
            ],
        ] as const) {
            void hipIdx
            const anklePos = { x: a.x, y: a.y + lift }
            set(ankle, anklePos, z)
            set(knee, this.solveKnee(pose.hip, anklePos), z)
            set(
                heel,
                { x: anklePos.x - 0.05, y: anklePos.y - d.ankleHeight * 0.6 },
                z
            )
            set(
                toe,
                {
                    x: anklePos.x + d.footLength * 0.8,
                    y: a.y - d.ankleHeight + 0.01,
                },
                z
            )
        }

        const shoulder = {
            x: pose.hip.x + d.torso * Math.sin(pose.trunkLean),
            y: pose.hip.y + d.torso * Math.cos(pose.trunkLean),
        }
        set(L.LEFT_SHOULDER, shoulder, zs)
        set(L.RIGHT_SHOULDER, shoulder, -zs)
        for (const [s, e, w, pinky, index, thumb, z, flex, elbowFlex] of [
            [
                L.LEFT_SHOULDER,
                L.LEFT_ELBOW,
                L.LEFT_WRIST,
                L.LEFT_PINKY,
                L.LEFT_INDEX,
                L.LEFT_THUMB,
                zs,
                pose.leftArm,
                pose.leftElbow,
            ],
            [
                L.RIGHT_SHOULDER,
                L.RIGHT_ELBOW,
                L.RIGHT_WRIST,
                L.RIGHT_PINKY,
                L.RIGHT_INDEX,
                L.RIGHT_THUMB,
                -zs,
                pose.rightArm,
                pose.rightElbow,
            ],
        ] as const) {
            void s
            // Arms hang with gravity; flexion swings them forward (radians from straight down).
            const elbow = {
                x: shoulder.x + d.upperArm * Math.sin(flex),
                y: shoulder.y - d.upperArm * Math.cos(flex),
            }
            const fore = flex + elbowFlex
            const wrist = {
                x: elbow.x + d.forearm * Math.sin(fore),
                y: elbow.y - d.forearm * Math.cos(fore),
            }
            set(e, elbow, z)
            set(w, wrist, z)
            for (const finger of [pinky, index, thumb])
                set(finger, { x: wrist.x + 0.03, y: wrist.y - 0.04 }, z)
        }

        const neckTop = {
            x: shoulder.x + d.neck * Math.sin(pose.trunkLean * 0.6),
            y: shoulder.y + d.neck * Math.cos(pose.trunkLean * 0.6),
        }
        const face: [number, number, number][] = [
            [L.NOSE, 0.1, 0],
            [L.LEFT_EYE_INNER, 0.08, 0.02],
            [L.LEFT_EYE, 0.07, 0.03],
            [L.LEFT_EYE_OUTER, 0.06, 0.04],
            [L.RIGHT_EYE_INNER, 0.08, -0.02],
            [L.RIGHT_EYE, 0.07, -0.03],
            [L.RIGHT_EYE_OUTER, 0.06, -0.04],
            [L.LEFT_EAR, 0, 0.07],
            [L.RIGHT_EAR, 0, -0.07],
            [L.MOUTH_LEFT, 0.08, 0.02],
            [L.MOUTH_RIGHT, 0.08, -0.02],
        ]
        for (const [i, dx, z] of face) {
            set(
                i,
                {
                    x: neckTop.x + dx,
                    y:
                        neckTop.y -
                        (i === L.MOUTH_LEFT || i === L.MOUTH_RIGHT ? 0.06 : 0),
                },
                z
            )
        }
        return out
    }

    /** Two-link IK: knee in front of the hip–ankle line (knees bend forward). */
    private solveKnee(hip: Vec, ankle: Vec): Vec {
        const { thigh, shin } = this.dims
        const dx = ankle.x - hip.x
        const dy = ankle.y - hip.y
        const dist = Math.min(Math.hypot(dx, dy), thigh + shin - 1e-6)
        const a = (thigh * thigh - shin * shin + dist * dist) / (2 * dist)
        const h = Math.sqrt(Math.max(thigh * thigh - a * a, 0))
        const ux = dx / Math.hypot(dx, dy)
        const uy = dy / Math.hypot(dx, dy)
        const mx = hip.x + a * ux
        const my = hip.y + a * uy
        // Perpendicular pointing forward (+x side of the hip→ankle vector).
        const px = -uy
        const py = ux
        const sign = px >= 0 ? 1 : -1
        return { x: mx + sign * h * px, y: my + sign * h * py }
    }
}

/** Orthographic side-view camera that maps world metres to image-normalized points. */
export class SideCamera {
    constructor(
        readonly aspectRatio = 9 / 16,
        /** Image heights per metre. */
        readonly scale = 0.42,
        readonly groundAt = 0.92,
        readonly centerX = 0.15
    ) {}

    project(
        joint: { x: number; y: number; z: number },
        visibility: number
    ): PosePoint {
        const u = (joint.x - this.centerX) * this.scale + 0.5 * this.aspectRatio
        return {
            x: u / this.aspectRatio,
            y: this.groundAt - joint.y * this.scale,
            z: -joint.z * this.scale,
            visibility,
        }
    }
}
