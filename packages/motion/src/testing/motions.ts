import type { BodyModel, KinematicPose } from './body-model'

/** A periodic movement: pose as a function of the phase p ∈ [0, 1] of one repetition. */
export interface Movement {
    readonly name: string
    rest(model: BodyModel): KinematicPose
    at(model: BodyModel, p: number): KinematicPose
}

const smooth = (t: number) => {
    const c = Math.min(1, Math.max(0, t))
    return c * c * (3 - 2 * c)
}
/** 0 → 1 over [a, b], 1 over [b, c], 1 → 0 over [c, d]. */
const plateau = (p: number, a: number, b: number, c: number, d: number) =>
    p < b
        ? smooth((p - a) / (b - a))
        : p <= c
          ? 1
          : 1 - smooth((p - c) / (d - c))

const deg = (x: number) => (x * Math.PI) / 180
/** Foot clearance while a foot travels between floor and box (metres). */
const liftArc = (t: number) =>
    Math.sin(Math.PI * Math.min(1, Math.max(0, t))) * 0.12

function standing(model: BodyModel, hipX = 0): KinematicPose {
    const ah = model.dims.ankleHeight
    return {
        hip: { x: hipX, y: model.standingHipHeight() },
        trunkLean: deg(3),
        leftAnkle: { x: hipX + 0.02, y: ah },
        rightAnkle: { x: hipX - 0.02, y: ah },
        leftArm: deg(5),
        rightArm: deg(5),
        leftElbow: deg(10),
        rightElbow: deg(10),
    }
}

/**
 * Step-up onto a box in front (spec MVP core): lead leg on, rise, stand on the box,
 * step down trail leg first, lead leg returns. The hips rise by the box height.
 */
export class StepUp implements Movement {
    readonly name = 'step-up'

    constructor(
        readonly boxHeight = 0.2,
        readonly boxX = 0.3
    ) {}

    rest(model: BodyModel): KinematicPose {
        return standing(model)
    }

    at(model: BodyModel, p: number): KinematicPose {
        const base = standing(model)
        const ah = model.dims.ankleHeight
        const rise = plateau(p, 0.15, 0.45, 0.55, 0.85)
        const lead = plateau(p, 0, 0.15, 0.85, 1)
        const trail = plateau(p, 0.3, 0.45, 0.55, 0.7)
        const liftArc = (t: number) =>
            Math.sin(Math.PI * Math.min(1, Math.max(0, t))) * 0.12
        const leadAirborne =
            p < 0.15
                ? liftArc(p / 0.15)
                : p > 0.85
                  ? liftArc((p - 0.85) / 0.15)
                  : 0
        const trailAirborne =
            p > 0.3 && p < 0.45
                ? liftArc((p - 0.3) / 0.15)
                : p > 0.55 && p < 0.7
                  ? liftArc((p - 0.55) / 0.15)
                  : 0
        const hipX = rise * this.boxX
        return {
            ...base,
            hip: { x: hipX, y: base.hip.y + rise * this.boxHeight },
            trunkLean: deg(3 + 12 * Math.sin(Math.PI * rise)),
            leftAnkle: {
                x: 0.02 + lead * (this.boxX + 0.02 - 0.02),
                y: ah + lead * this.boxHeight + leadAirborne,
            },
            rightAnkle: {
                x: -0.02 + trail * this.boxX,
                y: ah + trail * this.boxHeight + trailAirborne,
            },
            leftArm: deg(5 - 20 * Math.sin(2 * Math.PI * p)),
            rightArm: deg(5 + 20 * Math.sin(2 * Math.PI * p)),
        }
    }
}

/** Bodyweight squat to roughly 90° of knee flexion; hips go down and back. */
export class Squat implements Movement {
    readonly name = 'squat'

    constructor(readonly depth = 0.42) {}

    rest(model: BodyModel): KinematicPose {
        return standing(model)
    }

    at(model: BodyModel, p: number): KinematicPose {
        const base = standing(model)
        const down = plateau(p, 0, 0.42, 0.5, 0.95)
        return {
            ...base,
            hip: { x: -0.18 * down, y: base.hip.y - this.depth * down },
            trunkLean: deg(3 + 32 * down),
            leftArm: deg(5 + 80 * down),
            rightArm: deg(5 + 80 * down),
        }
    }
}

/** Calf raise: heels lift ~7 cm. */
export class CalfRaise implements Movement {
    readonly name = 'calf-raise'

    rest(model: BodyModel): KinematicPose {
        return standing(model)
    }

    at(model: BodyModel, p: number): KinematicPose {
        const base = standing(model)
        const up = plateau(p, 0, 0.35, 0.55, 0.95)
        const lift = 0.07 * up
        return { ...base, hip: { x: 0, y: base.hip.y + lift }, heelLift: lift }
    }
}
