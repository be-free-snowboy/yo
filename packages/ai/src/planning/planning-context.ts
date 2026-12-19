import {
    Result,
    ValidationError,
    WEEKDAYS,
    type Exercise,
    type ExerciseId,
    type GoalHistory,
    type MuscleGroup,
    type PainLight,
    type SetPiece,
    type SetPieceId,
    type TrainingGoal,
    type UserProfile,
    type WeekPlan,
    type Weekday,
} from '@yo/domain'
import {
    DEFAULT_PROGRESSION_POLICY,
    WeekMetrics,
    type GoalDiff,
    type ProgressionAction,
    type WeeklyReview,
} from '@yo/coach'
import { deepFreeze } from './freeze'

/** The facts the model sees for one exercise. Opaque `ref`, never a stored id. */
export interface ContextExercise {
    readonly ref: string
    /** Korean exercise name from the library or the user's own label. */
    readonly name: string
    readonly modality: string
    readonly muscles: readonly {
        readonly group: MuscleGroup
        readonly weight: number
    }[]
    /** False for exercises paused by the pain light (red): never to be scheduled. */
    readonly schedulable: boolean
    /** Next week's goal, already decided by the rule engine. */
    readonly nextWeek:
        | { readonly sets: number; readonly reps: number }
        | { readonly sets: number; readonly seconds: number }
        | null
    /** Days the rule engine planned; place the exercise on exactly this many days. */
    readonly ruleDays: readonly Weekday[]
    /** Last week, when the exercise was in last week's plan. */
    readonly lastWeek?: {
        readonly completion: number
        readonly sessionRpe?: number
        /** Pain as a traffic-light colour only (spec "통증 신호등"); never a score. */
        readonly painLight?: PainLight
    }
    /** The rule engine's decision and its one-line reason. */
    readonly decision?: {
        readonly action: ProgressionAction
        readonly reason: string
    }
}

/** The JSON sent to the model: aggregates only (invariant 1, YO_ARCHITECTURE §8). */
export interface PlanningPayload {
    readonly goal: TrainingGoal
    readonly availableDays: readonly Weekday[]
    readonly adherence: {
        /** Share of planned days trained, oldest week first, up to the last four. */
        readonly recentWeeks: readonly number[]
        readonly plannedDays: number
        readonly trainedDays: number
    }
    /** The rule engine proposes training on fewer days (low adherence). */
    readonly fewerDaysSuggested?: {
        readonly fromDays: number
        readonly toDays: number
    }
    readonly exercises: readonly ContextExercise[]
    readonly ruleLayout: readonly {
        readonly weekday: Weekday
        readonly exercises: readonly string[]
    }[]
}

/** Local-only decoding table entry for one ref. */
export interface RefEntry {
    readonly ref: string
    readonly exerciseId: ExerciseId
    /** The rule engine's goal for next week; absent for paused (red) exercises. */
    readonly setPieceId?: SetPieceId
    readonly schedulable: boolean
    readonly ruleDays: readonly Weekday[]
}

/**
 * What one planning request needs: the payload for the model and, kept on the device,
 * the ref ↔ id table and the rule-engine plan the answer is checked against.
 */
export interface PlanningContext {
    readonly payload: PlanningPayload
    readonly refs: ReadonlyMap<string, RefEntry>
    readonly availableDays: readonly Weekday[]
    readonly rulePlan: WeekPlan
}

export interface PlanningContextInput {
    readonly review: WeeklyReview
    /** Only `goal` and `availableDays` are read. */
    readonly profile: Pick<UserProfile, 'goal' | 'availableDays'>
    /** The user's exercises (names and muscles of next week's variants). */
    readonly exercises: readonly Exercise[]
    /** Goal histories as given to the review composer (resolves unchanged goals). */
    readonly histories: ReadonlyMap<ExerciseId, GoalHistory>
    /** Adherence ratios of the weeks before the reviewed one, oldest first. */
    readonly recentAdherence?: readonly number[]
}

/**
 * The rule engine's reason as the model may see it. A sore area is health information
 * like a pain score (spec: AI에는 요약 수치만, 통증은 신호등 색만), so a removal or switch
 * for a sore area is sent without the body part (final trial, F2).
 */
function modelReason(diff: GoalDiff): string {
    if (diff.decision.ruleId !== 'sore-area') return diff.decision.reason
    return diff.decision.action === 'switchEasier'
        ? '몸 상태에 맞춰 더 쉬운 운동으로 바꿔요.'
        : '몸 상태에 맞춰 다음 주 계획에서 빼요.'
}

const round2 = (n: number) =>
    Math.round(Math.min(Math.max(n, 0), 1) * 100) / 100

/**
 * Builds the AI's view of the week from the rule engine's review (spec "AI 루틴 설계").
 * Included: exercise names and muscle groups, next week's targets, four weeks of
 * adherence, session RPE, pain light colour, available weekdays and the goal. Never
 * included: the user's name or time zone, pain scores, video or skeleton data, stored
 * record ids or free-text notes — the payload is assembled field by field from an
 * allow-list, so nothing else can leak in.
 */
export class PlanningContextBuilder {
    build(
        input: PlanningContextInput
    ): Result<PlanningContext, ValidationError> {
        const { review, profile } = input
        const plan = review.proposedPlan
        const exerciseById = new Map(input.exercises.map((e) => [e.id, e]))
        const pieces = this.indexPieces(input.histories, review.newGoals)

        const refs = new Map<string, RefEntry>()
        const refOfExercise = new Map<ExerciseId, string>()
        const entries: ContextExercise[] = []
        const lights = new Map<ExerciseId, PainLight>()
        for (const week of review.weeks)
            if (week.light) lights.set(week.exercise.id, week.light)

        const nextRef = () => `e${refs.size + 1}`
        const add = (
            exercise: Exercise,
            piece: SetPiece | undefined,
            ruleDays: readonly Weekday[]
        ) => {
            const ref = nextRef()
            const red = lights.get(exercise.id) === 'red'
            const schedulable = piece !== undefined && !red
            refs.set(
                ref,
                Object.freeze({
                    ref,
                    exerciseId: exercise.id,
                    ...(piece ? { setPieceId: piece.id } : {}),
                    schedulable,
                    ruleDays: Object.freeze([...ruleDays]),
                })
            )
            refOfExercise.set(exercise.id, ref)
            entries.push(
                this.describe(
                    ref,
                    exercise,
                    piece,
                    ruleDays,
                    schedulable,
                    review
                )
            )
        }

        // Next week's exercises, in the order the rule engine first trains them.
        for (const pieceId of this.orderedPieceIds(plan)) {
            const piece = pieces.get(pieceId)
            const exercise = piece
                ? exerciseById.get(piece.exerciseId)
                : undefined
            if (!piece || !exercise)
                return Result.err(
                    new ValidationError(
                        'ai_context.unresolved_goal',
                        'A goal of the proposed plan is not in the given histories or exercises'
                    )
                )
            if (refOfExercise.has(exercise.id))
                return Result.err(
                    new ValidationError(
                        'ai_context.duplicate_exercise',
                        'The proposed plan holds two goals for one exercise'
                    )
                )
            add(
                exercise,
                piece,
                WEEKDAYS.filter((d) => plan.days[d].includes(pieceId))
            )
        }
        // Last week's exercises that leave the plan (e.g. paused by the pain light).
        for (const week of review.weeks)
            if (!refOfExercise.has(week.exercise.id))
                add(week.exercise, undefined, [])

        const recent = [
            ...(input.recentAdherence ?? []).slice(-3),
            review.adherence.ratio,
        ].map(round2)
        const ruleLayout = WEEKDAYS.filter((d) => plan.days[d].length > 0).map(
            (weekday) => ({
                weekday,
                exercises: plan.days[weekday].map((id) => {
                    const piece = pieces.get(id)
                    return piece
                        ? (refOfExercise.get(piece.exerciseId) ?? '')
                        : ''
                }),
            })
        )
        const suggestion = review.scheduleSuggestion
        const payload: PlanningPayload = {
            goal: profile.goal,
            availableDays: [...profile.availableDays],
            adherence: {
                recentWeeks: recent,
                plannedDays: review.adherence.plannedDays,
                trainedDays: review.adherence.trainedDays,
            },
            ...(suggestion
                ? {
                      fewerDaysSuggested: {
                          fromDays: suggestion.fromDays,
                          toDays: suggestion.toDays,
                      },
                  }
                : {}),
            exercises: entries,
            ruleLayout,
        }
        return Result.ok(
            Object.freeze({
                payload: deepFreeze(payload),
                refs,
                availableDays: Object.freeze([...profile.availableDays]),
                rulePlan: plan,
            })
        )
    }

    private describe(
        ref: string,
        exercise: Exercise,
        piece: SetPiece | undefined,
        ruleDays: readonly Weekday[],
        schedulable: boolean,
        review: WeeklyReview
    ): ContextExercise {
        const week = review.weeks.find((w) => w.exercise.id === exercise.id)
        const metrics = week
            ? WeekMetrics.of(week, DEFAULT_PROGRESSION_POLICY.assumedRpe)
            : undefined
        const diff: GoalDiff | undefined = review.diffs.find(
            (d) =>
                d.exerciseId === exercise.id ||
                d.after?.exerciseId === exercise.id
        )
        const nextWeek =
            piece && schedulable
                ? piece.target.type === 'reps'
                    ? { sets: piece.sets, reps: piece.target.reps }
                    : { sets: piece.sets, seconds: piece.target.seconds }
                : null
        return {
            ref,
            name: exercise.name,
            modality: exercise.modality,
            muscles: exercise.muscles.map((m) => ({
                group: m.group,
                weight: m.weight,
            })),
            schedulable,
            nextWeek,
            ruleDays: [...ruleDays],
            ...(week && metrics
                ? {
                      lastWeek: {
                          completion: round2(metrics.completion),
                          ...(week.rpe !== undefined
                              ? { sessionRpe: week.rpe }
                              : {}),
                          ...(week.light ? { painLight: week.light } : {}),
                      },
                  }
                : {}),
            ...(diff
                ? {
                      decision: {
                          action: diff.decision.action,
                          reason: modelReason(diff),
                      },
                  }
                : {}),
        }
    }

    /** Set piece ids of the plan in first-trained order (ISO weekday, then position). */
    private orderedPieceIds(plan: WeekPlan): SetPieceId[] {
        const out: SetPieceId[] = []
        for (const day of WEEKDAYS)
            for (const id of plan.days[day]) if (!out.includes(id)) out.push(id)
        return out
    }

    private indexPieces(
        histories: ReadonlyMap<ExerciseId, GoalHistory>,
        newGoals: readonly SetPiece[]
    ): Map<SetPieceId, SetPiece> {
        const out = new Map<SetPieceId, SetPiece>()
        for (const history of histories.values())
            for (const v of history.all()) out.set(v.id, v)
        for (const goal of newGoals) out.set(goal.id, goal)
        return out
    }
}
