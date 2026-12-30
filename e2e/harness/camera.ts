import { stepUpFrames } from '@yo/application/testing'
import type { PoseFrame } from '@yo/motion'
import {
    SyntheticPoseStream,
    type BodyModel,
    type KinematicPose,
    type Movement,
} from '@yo/motion/testing'

const deg = (x: number) => (x * Math.PI) / 180
const smooth = (t: number) => {
    const c = Math.min(1, Math.max(0, t))
    return c * c * (3 - 2 * c)
}

/**
 * A wall push-up seen from the side: arms reach forward at shoulder height to the wall
 * and the elbows bend to about 75° and straighten again, the body leaning in a little.
 * (`@yo/motion/testing` has step-ups, squats and calf raises; a knee-friendly upper-body
 * movement is what a rehab user with a sore knee is given.)
 */
export class WallPushUp implements Movement {
    readonly name = 'wall-push-up'

    rest(model: BodyModel): KinematicPose {
        return this.pose(model, 0)
    }

    at(model: BodyModel, p: number): KinematicPose {
        // Down over the first 40 %, hold, back up by 90 %.
        const bend =
            p < 0.4
                ? smooth(p / 0.4)
                : p < 0.5
                  ? 1
                  : 1 - smooth((p - 0.5) / 0.4)
        return this.pose(model, bend)
    }

    private pose(model: BodyModel, bend: number): KinematicPose {
        const ah = model.dims.ankleHeight
        const lean = deg(12 + 10 * bend)
        return {
            hip: { x: 0, y: model.standingHipHeight() },
            trunkLean: lean,
            leftAnkle: { x: -0.15, y: ah },
            rightAnkle: { x: -0.19, y: ah },
            leftArm: deg(85),
            rightArm: deg(85),
            leftElbow: deg(8 + 70 * bend),
            rightElbow: deg(8 + 70 * bend),
        }
    }
}

/** Wall push-ups in front of the camera, frame times from `startMs`. */
export function wallPushUpFrames(
    reps: number,
    startMs: number,
    options: {
        readonly seed?: number
        readonly leadMs?: number
        readonly tailMs?: number
        readonly repMs?: number
    } = {}
): PoseFrame[] {
    return new SyntheticPoseStream(new WallPushUp(), {
        seed: options.seed ?? 17,
    })
        .still(options.leadMs ?? 2000)
        .reps(reps, options.repMs ?? 2200)
        .still(options.tailMs ?? 4000)
        .frames(startMs)
}

/** Exercises this harness can perform in front of the camera. */
export const canPerform = (exerciseId: string) =>
    exerciseId === 'ex.wall-push-up' || exerciseId === 'ex.step-up'

/** Synthetic frames of `reps` repetitions of a camera-counted exercise. */
export function framesFor(
    exerciseId: string,
    reps: number,
    options: { readonly startMs: number; readonly seed: number }
): PoseFrame[] {
    switch (exerciseId) {
        case 'ex.wall-push-up':
            return wallPushUpFrames(reps, options.startMs, {
                seed: options.seed,
            })
        case 'ex.step-up':
            return stepUpFrames(reps, options.startMs, {
                randomSeed: options.seed,
                tailMs: 8000,
            })
        default:
            throw new Error(`no synthetic camera stream for ${exerciseId}`)
    }
}
