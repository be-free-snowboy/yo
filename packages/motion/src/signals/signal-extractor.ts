import { mirrorLandmark, type BodySide, type SignalSpec } from '@yo/domain'
import { NormalizedPoses, type NormalizedPose } from '../pose/body-normalizer'

/** Turns a normalized pose into one number, or `null` when its joints are not visible. */
export interface SignalExtractor {
    readonly spec: SignalSpec
    /** Natural magnitude of the signal (90° for angles, 1 torso for lengths). */
    readonly naturalScale: number
    /** Every landmark the signal reads (both sides for `avg`). */
    requiredJoints(): number[]
    extract(pose: NormalizedPose): number | null
}

abstract class SidedSignal implements SignalExtractor {
    abstract readonly naturalScale: number

    constructor(readonly spec: SignalSpec) {}

    requiredJoints(): number[] {
        const sides = this.sides()
        return [...new Set(sides.flatMap((joints) => joints))]
    }

    extract(pose: NormalizedPose): number | null {
        const values: number[] = []
        for (const joints of this.sides()) {
            if (!joints.every((j) => NormalizedPoses.visible(pose, j))) continue
            const v = this.measure(pose, joints)
            if (v !== null && Number.isFinite(v)) values.push(v)
        }
        if (values.length === 0) return null
        return values.reduce((a, b) => a + b, 0) / values.length
    }

    protected abstract measure(
        pose: NormalizedPose,
        joints: readonly number[]
    ): number | null

    private sides(): (readonly number[])[] {
        const left = this.spec.joints
        const right = left.map(mirrorLandmark)
        const pick: Record<BodySide, (readonly number[])[]> = {
            L: [left],
            R: [right],
            avg: [left, right],
        }
        return pick[this.spec.side]
    }
}

/** Angle in degrees at the middle joint. */
export class AngleSignal extends SidedSignal {
    readonly naturalScale = 90

    protected measure(
        pose: NormalizedPose,
        [a, b, c]: readonly number[]
    ): number | null {
        if (a === undefined || b === undefined || c === undefined) return null
        const { x, y } = NormalizedPoses
        const v1x = x(pose, a) - x(pose, b)
        const v1y = y(pose, a) - y(pose, b)
        const v2x = x(pose, c) - x(pose, b)
        const v2y = y(pose, c) - y(pose, b)
        const n1 = Math.hypot(v1x, v1y)
        const n2 = Math.hypot(v2x, v2y)
        if (n1 < 1e-6 || n2 < 1e-6) return null
        const cos = Math.max(
            -1,
            Math.min(1, (v1x * v2x + v1y * v2y) / (n1 * n2))
        )
        return (Math.acos(cos) * 180) / Math.PI
    }
}

/**
 * Absolute height of the mean of the joints, in torso lengths above the image bottom.
 * Consumers subtract a rest baseline, so thresholds are rises above rest.
 */
export class HeightSignal extends SidedSignal {
    readonly naturalScale = 0.5

    protected measure(pose: NormalizedPose, joints: readonly number[]): number {
        const mean =
            joints.reduce((sum, j) => sum + NormalizedPoses.y(pose, j), 0) /
            joints.length
        return pose.hipElevation + mean
    }
}

/** Distance between two joints in torso lengths. */
export class DistanceSignal extends SidedSignal {
    readonly naturalScale = 1

    protected measure(
        pose: NormalizedPose,
        [a, b]: readonly number[]
    ): number | null {
        if (a === undefined || b === undefined) return null
        const { x, y } = NormalizedPoses
        return Math.hypot(x(pose, a) - x(pose, b), y(pose, a) - y(pose, b))
    }
}

/** Builds the extractor for a spec (open for new kinds through the registry). */
export class SignalExtractorFactory {
    private readonly registry = new Map<
        SignalSpec['kind'],
        (spec: SignalSpec) => SignalExtractor
    >([
        ['angle', (s) => new AngleSignal(s)],
        ['height', (s) => new HeightSignal(s)],
        ['distance', (s) => new DistanceSignal(s)],
    ])

    /** Registers (or replaces) the extractor for a signal kind — open for extension. */
    register(
        kind: SignalSpec['kind'],
        build: (spec: SignalSpec) => SignalExtractor
    ): this {
        this.registry.set(kind, build)
        return this
    }

    create(spec: SignalSpec): SignalExtractor {
        const build = this.registry.get(spec.kind)
        if (!build)
            throw new Error(
                `No extractor registered for signal kind "${spec.kind}"`
            )
        return build(spec)
    }

    /** Height signals are measured relative to a rest baseline. */
    static needsBaseline(spec: SignalSpec): boolean {
        return spec.kind === 'height'
    }
}
