import { Result } from '../shared/result'
import { ValidationError } from '../shared/errors'
import { isLandmarkIndex } from './landmarks'

export type SignalKind = 'angle' | 'height' | 'distance'
export type BodySide = 'L' | 'R' | 'avg'

/**
 * Which one-dimensional signal is derived from the skeleton to count repetitions.
 *
 * * `angle` — angle in degrees at `joints[1]` between `joints[0]` and `joints[2]`.
 * * `height` — vertical rise of the mean of `joints` above its rest baseline, in torso
 *   lengths (e.g. hips for step-ups).
 * * `distance` — distance between `joints[0]` and `joints[1]` in torso lengths.
 *
 * Joints are given for the subject's left side; `side` selects left, right (mirrored)
 * or the average of both.
 */
export interface SignalSpec {
    readonly kind: SignalKind
    readonly joints: readonly number[]
    readonly side: BodySide
}

const ARITY: Record<SignalKind, (n: number) => boolean> = {
    angle: (n) => n === 3,
    height: (n) => n >= 1 && n <= 4,
    distance: (n) => n === 2,
}

export const SignalSpecs = {
    parse(input: {
        kind: string
        joints: readonly number[]
        side: string
    }): Result<SignalSpec, ValidationError> {
        const kind = input.kind as SignalKind
        if (!Object.hasOwn(ARITY, kind)) {
            return Result.err(
                new ValidationError(
                    'signal.kind',
                    `Unknown signal kind "${input.kind}"`
                )
            )
        }
        if (!['L', 'R', 'avg'].includes(input.side)) {
            return Result.err(
                new ValidationError(
                    'signal.side',
                    `Unknown side "${input.side}"`
                )
            )
        }
        if (
            !ARITY[kind](input.joints.length) ||
            !input.joints.every(isLandmarkIndex)
        ) {
            return Result.err(
                new ValidationError(
                    'signal.joints',
                    `Invalid joints for ${kind} signal`,
                    {
                        joints: [...input.joints],
                    }
                )
            )
        }
        return Result.ok(
            Object.freeze({
                kind,
                joints: Object.freeze([...input.joints]),
                side: input.side as BodySide,
            })
        )
    },
    /** Stable textual key, e.g. `angle:23-25-27:avg`. */
    key(spec: SignalSpec): string {
        return `${spec.kind}:${spec.joints.join('-')}:${spec.side}`
    },
    equals(a: SignalSpec, b: SignalSpec): boolean {
        return SignalSpecs.key(a) === SignalSpecs.key(b)
    },
} as const
