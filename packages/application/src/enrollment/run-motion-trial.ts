import {
    EnrollmentTrial,
    StarterCalibrator,
    TrialAdvisor,
    type EnrollmentProposal,
    type PoseFrame,
    type TemplateDraft,
    type TrialAdvice,
    type TrialResult,
} from '@yo/motion'
import {
    Result,
    type CameraView,
    type ExerciseId,
    type MotionTemplate,
} from '@yo/domain'
import type { Repositories } from '../ports/repositories'
import { ApplicationError, AppErrors } from '../shared/errors'
import type { Outcome, UseCase } from '../shared/use-case'

export interface MotionTrialInput {
    readonly exerciseId: ExerciseId
    /** Live frames of the user doing five reps. */
    readonly frames: readonly PoseFrame[]
    /**
     * The draft from `AnalyzeReferenceClip` (with its proposal for fallbacks). Absent:
     * the exercise's starter template is calibrated from the trial instead.
     */
    readonly draft?: TemplateDraft
    readonly proposal?: EnrollmentProposal
    readonly triedViews?: readonly CameraView[]
}

export interface MotionTrialResult {
    readonly trial: TrialResult
    readonly advice: TrialAdvice
    /** The draft that counted the trial correctly: save it with `SaveMotionTemplate`. */
    readonly draftToSave?: TemplateDraft
}

/**
 * "시험 5회" (spec 동작 등록 step 6): replays the five live reps through the counter.
 * A recorded draft is checked as is; on a mismatch `TrialAdvisor` recalibrates, tries
 * the next signal, another view, or asks for a new recording. A library starter is
 * always personalized by `StarterCalibrator` from the trial itself (an uncalibrated
 * starter never counts a workout; trial #2, m8).
 */
export class RunMotionTrial implements UseCase<
    MotionTrialInput,
    MotionTrialResult
> {
    private readonly trial: EnrollmentTrial
    private readonly calibrator: StarterCalibrator
    private readonly advisor: TrialAdvisor

    constructor(
        private readonly deps: {
            readonly repos: Pick<Repositories, 'exercises' | 'templates'>
            readonly expectedReps?: number
        }
    ) {
        this.trial = new EnrollmentTrial(deps.expectedReps ?? 5)
        this.calibrator = new StarterCalibrator()
        this.advisor = new TrialAdvisor(this.calibrator)
    }

    async execute(input: MotionTrialInput): Outcome<MotionTrialResult> {
        const exercise = await this.deps.repos.exercises.get(input.exerciseId)
        if (!exercise)
            return Result.err(AppErrors.notFound('exercise', input.exerciseId))
        const tried = input.triedViews ?? []
        if (input.draft) {
            const draft = input.draft
            const trial = this.trial.evaluate(draft, input.frames)
            const advice = this.advisor.advise(
                input.proposal,
                draft,
                trial,
                input.frames,
                tried.length > 0 ? tried : [draft.view]
            )
            return Result.ok(result(trial, advice, draft))
        }
        const template = await this.deps.repos.templates.latestFor(exercise.id)
        if (!template || !template.isStarter())
            return Result.err(
                new ApplicationError(
                    'enrollment.no_starter',
                    'Record a reference clip first: this exercise has no starter template to calibrate'
                )
            )
        return Result.ok(this.calibrate(template, input.frames, tried))
    }

    private calibrate(
        starter: MotionTemplate,
        frames: readonly PoseFrame[],
        tried: readonly CameraView[]
    ): MotionTrialResult {
        const calibrated = this.calibrator.fromTrial(starter, frames)
        if (calibrated.ok) {
            const trial = this.trial.evaluate(calibrated.value, frames)
            if (trial.matches)
                return {
                    trial,
                    advice: { kind: 'recalibrated', draft: calibrated.value },
                    draftToSave: calibrated.value,
                }
        }
        // The generic starter must never be accepted as is: ask for another view or a
        // recording instead.
        const trial = this.trial.evaluate(starter, frames)
        const advice = this.advisor.advise(
            undefined,
            starter,
            { ...trial, matches: false },
            frames,
            tried.length > 0 ? tried : [starter.view]
        )
        return { trial, advice }
    }
}

function result(
    trial: TrialResult,
    advice: TrialAdvice,
    draft: TemplateDraft
): MotionTrialResult {
    const draftToSave =
        advice.kind === 'accept'
            ? draft
            : advice.kind === 'recalibrated' || advice.kind === 'tryNextSignal'
              ? advice.draft
              : undefined
    return { trial, advice, ...(draftToSave ? { draftToSave } : {}) }
}
