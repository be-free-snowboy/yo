import type { TemplateDraft } from '@yo/motion'
import {
    MotionTemplate,
    Result,
    type DomainError,
    type Exercise,
    type ExerciseId,
    type IdGenerator,
} from '@yo/domain'
import type { Repositories } from '../ports/repositories'
import { AppErrors } from '../shared/errors'

/**
 * Stores a draft as the exercise's next template version (re-enrollment keeps history)
 * and attaches it, so the camera counts the exercise with it from now on. Used by motion
 * enrollment and by the first camera set of an exercise. Runs inside the caller's
 * transaction.
 */
export async function storeTemplate(
    repos: Pick<Repositories, 'exercises' | 'templates'>,
    ids: IdGenerator,
    exerciseId: ExerciseId,
    draft: TemplateDraft
): Promise<
    Result<
        {
            readonly exercise: ReturnType<Exercise['withMotionTemplate']>
            readonly template: MotionTemplate
        },
        DomainError
    >
> {
    const exercise = await repos.exercises.get(exerciseId)
    if (!exercise) return Result.err(AppErrors.notFound('exercise', exerciseId))
    const latest = await repos.templates.latestFor(exercise.id)
    const id = ids.next<'MotionTemplate'>('tpl')
    // Only the draft's own fields: the id and version are ours to decide.
    const fields = {
        view: draft.view,
        fps: draft.fps,
        frames: draft.frames,
        signal: draft.signal,
        thresholds: draft.thresholds,
        restSide: draft.restSide,
        repMs: draft.repMs,
        refRange: draft.refRange,
    }
    const template = latest
        ? latest.nextVersion({ ...fields, id })
        : MotionTemplate.create({
              ...fields,
              id,
              exerciseId: exercise.id,
              version: 1,
          })
    if (!template.ok) return Result.err(template.error)
    const counted = exercise.withMotionTemplate(template.value.id)
    await repos.templates.save(template.value)
    await repos.exercises.save(counted)
    return Result.ok({ exercise: counted, template: template.value })
}
