import type { PoseFrame } from '../pose/pose-frame'
import { EnrollmentTrial } from './enrollment-trial'
import type { TemplateDraft } from './motion-enrollment'
import { StarterCalibrator, type StarterSpec } from './starter-calibrator'

export interface SetCalibratorOptions {
    /** Repetitions that must agree before the personal template is trusted. */
    readonly reps: number
    /** How often the movement seen so far is analysed. */
    readonly everyMs: number
    /** Frames kept for the analysis. */
    readonly maxMs: number
    /** Frames are thinned to this rate: enough for a movement, light on a phone. */
    readonly sampleHz: number
    /** The user's range must be at least this share of the starter's typical range. */
    readonly minRangeShare: number
}

const DEFAULTS: SetCalibratorOptions = {
    reps: 5,
    everyMs: 1000,
    maxMs: 90_000,
    sampleHz: 15,
    minRangeShare: 0.5,
}

/**
 * Learns a user's own movement during their first camera set of an exercise, so nobody
 * has to pass a separate "시험 5회" before the camera helps them. The generic starter
 * still never counts (trial #2, m8): the first repetitions are only watched, and they are
 * counted at once, by the calibrated template, when that template counts them all.
 */
export class SetCalibrator {
    private readonly options: SetCalibratorOptions
    private readonly calibrator = new StarterCalibrator()
    private readonly kept: PoseFrame[] = []
    private analysedAt: number | undefined
    private repsSeen = 0

    constructor(
        private readonly starter: StarterSpec,
        options: Partial<SetCalibratorOptions> = {}
    ) {
        this.options = { ...DEFAULTS, ...options }
    }

    /** Repetitions to do before counting starts. */
    get target(): number {
        return this.options.reps
    }

    /** Repetitions recognised so far (at most `target`). */
    get seen(): number {
        return Math.min(this.repsSeen, this.options.reps)
    }

    /** The frames watched so far, to be counted by the calibrated template. */
    get frames(): readonly PoseFrame[] {
        return this.kept
    }

    /** Takes a frame; returns the personal template once the movement is understood. */
    observe(frame: PoseFrame): TemplateDraft | null {
        const at = frame.timestampMs
        const last = this.kept.at(-1)?.timestampMs
        if (last !== undefined && at - last < 1000 / this.options.sampleHz - 5)
            return null
        this.kept.push(frame)
        while (
            this.kept.length > 0 &&
            at - (this.kept[0] as PoseFrame).timestampMs > this.options.maxMs
        )
            this.kept.shift()
        this.analysedAt ??= at
        if (at - this.analysedAt < this.options.everyMs) return null
        this.analysedAt = at
        return this.analyse()
    }

    private analyse(): TemplateDraft | null {
        const draft = this.calibrator.fromTrial(this.starter, this.kept)
        if (!draft.ok) return null
        const template = draft.value
        if (
            template.refRange <
            this.starter.refRange * this.options.minRangeShare
        )
            return null
        const { counted } = new EnrollmentTrial(this.options.reps).evaluate(
            template,
            this.kept
        )
        this.repsSeen = Math.max(this.repsSeen, counted)
        return counted >= this.options.reps ? template : null
    }
}
