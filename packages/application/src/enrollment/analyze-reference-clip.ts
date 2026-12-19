import {
    MotionEnrollment,
    type EnrollmentProposal,
    type PoseFrame,
} from '@yo/motion'
import { Result, type CameraView, type ExerciseId } from '@yo/domain'
import type { Repositories } from '../ports/repositories'
import { AppErrors } from '../shared/errors'
import type { Outcome, UseCase } from '../shared/use-case'

export interface ReferenceClipInput {
    readonly exerciseId: ExerciseId
    readonly frames: readonly PoseFrame[]
    readonly view: CameraView
}

/**
 * "동작 등록" step 1: a reference clip of 5–10 reps → skeleton → the clearest periodic
 * signal and its thresholds (a template draft) plus the ranked alternatives the trial
 * advisor can fall back to. Nothing is stored until the trial confirms it.
 */
export class AnalyzeReferenceClip implements UseCase<
    ReferenceClipInput,
    EnrollmentProposal
> {
    constructor(
        private readonly deps: {
            readonly repos: Pick<Repositories, 'exercises'>
            readonly enrollment?: MotionEnrollment
        }
    ) {}

    async execute(input: ReferenceClipInput): Outcome<EnrollmentProposal> {
        if (!(await this.deps.repos.exercises.get(input.exerciseId)))
            return Result.err(AppErrors.notFound('exercise', input.exerciseId))
        const enrollment = this.deps.enrollment ?? new MotionEnrollment()
        const proposal = enrollment.analyze(input.frames, input.view)
        return proposal.ok
            ? Result.ok(proposal.value)
            : Result.err(proposal.error)
    }
}
