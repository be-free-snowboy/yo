import type { TemplateDraft } from '@yo/motion'
import {
    MotionTemplate,
    Result,
    SetPiece,
    type Clock,
    type ExerciseId,
    type IdGenerator,
} from '@yo/domain'
import type { UnitOfWork } from '../ports/repositories'
import { AppErrors } from '../shared/errors'
import { transact } from '../shared/transaction'
import type { Outcome, UseCase } from '../shared/use-case'

export interface SaveTemplateInput {
    readonly exerciseId: ExerciseId
    /** The draft confirmed by the 5-rep trial. */
    readonly draft: TemplateDraft
    /**
     * Switch the exercise's goal to repetitions now that they can be counted
     * (a new goal version; invariant 4).
     */
    readonly repsGoal?: { readonly reps: number; readonly sets?: number }
}

export interface SaveTemplateResult {
    readonly template: MotionTemplate
    readonly goal?: SetPiece
}

const SWITCH_REASON = '동작을 등록해서 횟수 목표로 바꿨어요.'

/**
 * Stores a confirmed template as the exercise's next template version (re-enrollment
 * keeps history), attaches it — the exercise becomes camera-counted — and optionally
 * switches its goal to repetitions (invariant 3 now allows them).
 */
export class SaveMotionTemplate implements UseCase<
    SaveTemplateInput,
    SaveTemplateResult
> {
    constructor(
        private readonly deps: {
            readonly uow: UnitOfWork
            readonly clock: Clock
            readonly ids: IdGenerator
        }
    ) {}

    execute(input: SaveTemplateInput): Outcome<SaveTemplateResult> {
        const { uow, clock, ids } = this.deps
        return transact<SaveTemplateResult>(uow, async (repos) => {
            const exercise = await repos.exercises.get(input.exerciseId)
            if (!exercise)
                return Result.err(
                    AppErrors.notFound('exercise', input.exerciseId)
                )
            const latest = await repos.templates.latestFor(exercise.id)
            const id = ids.next<'MotionTemplate'>('tpl')
            // Only the draft's own fields: the id and version are ours to decide.
            const d = input.draft
            const fields = {
                view: d.view,
                fps: d.fps,
                frames: d.frames,
                signal: d.signal,
                thresholds: d.thresholds,
                restSide: d.restSide,
                repMs: d.repMs,
                refRange: d.refRange,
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

            if (!input.repsGoal) return Result.ok({ template: template.value })
            const today = clock.today()
            const history = await repos.setPieces.historyFor(exercise.id)
            const base = history.currentAt(today) ?? history.latest()
            const goal = base
                ? history.revise(
                      base,
                      ids.next<'SetPiece'>('sp'),
                      {
                          target: { type: 'reps', reps: input.repsGoal.reps },
                          ...(input.repsGoal.sets !== undefined
                              ? { sets: input.repsGoal.sets }
                              : {}),
                      },
                      {
                          validFrom: base.validFrom.isAfter(today)
                              ? base.validFrom
                              : today,
                          source: 'user',
                          reason: SWITCH_REASON,
                      },
                      counted
                  )
                : SetPiece.forReps(
                      ids.next<'SetPiece'>('sp'),
                      counted,
                      input.repsGoal.reps,
                      {
                          sets: input.repsGoal.sets ?? 2,
                          restSec: 45,
                          validFrom: today,
                          source: 'user',
                          reason: SWITCH_REASON,
                      }
                  )
            if (!goal.ok) return Result.err(goal.error)
            await repos.setPieces.save(goal.value)
            return Result.ok({ template: template.value, goal: goal.value })
        })
    }
}
