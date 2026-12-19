import {
    GoalHistory,
    Result,
    SetPiece,
    ValidationError,
    WeekPlan,
    Weekdays,
    emptyWeekDays,
    type Exercise,
    type ExerciseId,
    type IdGenerator,
    type LocalDate,
    type Session,
    type SetPieceId,
    type Target,
    type Weekday,
} from '@yo/domain'
import { PainLights, WeekMetrics, type ExerciseWeek } from './exercise-week'
import { GoalTrend } from './goal-trend'
import { PlateauDetector, type PlateauFlag } from './plateau'
import { DEFAULT_PROGRESSION_POLICY, type ProgressionPolicy } from './policy'
import { RuleChain, type ProgressionDecision } from './rules'

export interface ReviewInput {
    /** The week being reviewed. */
    readonly plan: WeekPlan
    /** The plan of the week before, for "two weeks running" rules. */
    readonly previousPlan?: WeekPlan
    readonly exercises: readonly Exercise[]
    readonly histories: ReadonlyMap<ExerciseId, GoalHistory>
    /** Sessions of the reviewed week and of the weeks before (for trends). */
    readonly sessions: readonly Session[]
}

/** One line of the "무엇이 왜 바뀌었는지" comparison screen. */
export interface GoalDiff {
    readonly exerciseId: ExerciseId
    readonly name: string
    readonly before: { readonly sets: number; readonly target: Target }
    /** Absent when the exercise leaves next week's plan. */
    readonly after?: {
        readonly exerciseId: ExerciseId
        readonly name: string
        readonly sets: number
        readonly target: Target
    }
    readonly decision: ProgressionDecision
    readonly changed: boolean
}

export interface AdherenceSummary {
    readonly plannedDays: number
    readonly trainedDays: number
    readonly ratio: number
    /** Weekdays with any training in the reviewed week. */
    readonly trainedWeekdays: readonly Weekday[]
}

export interface ScheduleSuggestion {
    readonly fromDays: number
    readonly toDays: number
    readonly days: readonly Weekday[]
    readonly reason: string
}

export interface WeeklyReview {
    readonly weekStart: LocalDate
    readonly nextWeekStart: LocalDate
    readonly adherence: AdherenceSummary
    readonly diffs: readonly GoalDiff[]
    /** New goal versions to store when the user accepts (nothing is saved before). */
    readonly newGoals: readonly SetPiece[]
    /** Next week's plan, status `proposed`. */
    readonly proposedPlan: WeekPlan
    readonly scheduleSuggestion?: ScheduleSuggestion
    readonly plateaus: readonly PlateauFlag[]
    readonly weeks: readonly ExerciseWeek[]
}

/**
 * Builds next week's proposal from last week (spec "주간 리뷰"): the rule chain decides
 * per exercise, the composer turns decisions into new goal *versions* (invariant 4) and a
 * proposed plan with the same day layout, plus the diff the user reviews. Nothing changes
 * until the user accepts.
 */
export class WeeklyReviewComposer {
    private readonly chain: RuleChain
    private readonly plateau: PlateauDetector

    constructor(
        private readonly policy: ProgressionPolicy = DEFAULT_PROGRESSION_POLICY,
        chain?: RuleChain
    ) {
        this.chain = chain ?? new RuleChain()
        this.plateau = new PlateauDetector(policy)
    }

    compose(
        input: ReviewInput,
        ids: IdGenerator
    ): Result<WeeklyReview, ValidationError> {
        const { plan } = input
        const nextWeekStart = plan.weekStart.addDays(7)
        const byId = new Map(input.exercises.map((e) => [e.id, e]))
        const pieces = this.indexPieces(input.histories)
        const adherence = this.adherence(plan, input.sessions)
        const weeks = this.exerciseWeeks(plan, input.sessions, pieces, byId)
        const previousWeeks = input.previousPlan
            ? this.exerciseWeeks(
                  input.previousPlan,
                  input.sessions,
                  pieces,
                  byId
              )
            : []

        const diffs: GoalDiff[] = []
        const newGoals: SetPiece[] = []
        const replacement = new Map<SetPieceId, SetPieceId | null>()
        let histories = new Map(input.histories)

        for (const week of weeks) {
            const history =
                histories.get(week.exercise.id) ??
                new GoalHistory(week.exercise.id, [week.goal])
            const previous = previousWeeks.find(
                (w) => w.exercise.id === week.exercise.id
            )
            const metrics = WeekMetrics.of(week, this.policy.assumedRpe)
            const userEdit = history
                .all()
                .find(
                    (v) =>
                        !v.validFrom.isBefore(nextWeekStart) &&
                        v.source === 'user'
                )
            const decision: ProgressionDecision = userEdit
                ? {
                      exerciseId: week.exercise.id,
                      ruleId: 'user-edit',
                      action: 'hold',
                      reason: '직접 바꾼 목표를 그대로 써요.',
                  }
                : this.chain.decide({
                      week,
                      previous,
                      metrics,
                      previousMetrics: previous
                          ? WeekMetrics.of(previous, this.policy.assumedRpe)
                          : undefined,
                      trend: new GoalTrend(history),
                      adherence: adherence.ratio,
                      policy: this.policy,
                      exerciseById: (id) => byId.get(id),
                  })
            const current =
                userEdit ?? history.currentAt(nextWeekStart) ?? week.goal
            const before = { sets: week.goal.sets, target: week.goal.target }

            if (decision.action === 'remove') {
                replacement.set(week.goal.id, null)
                diffs.push({
                    exerciseId: week.exercise.id,
                    name: week.exercise.name,
                    before,
                    decision,
                    changed: true,
                })
                continue
            }

            const targetExercise = decision.switchTo
                ? byId.get(decision.switchTo)
                : week.exercise
            if (!targetExercise)
                return Result.err(
                    new ValidationError(
                        'review.variant_missing',
                        `Variant ${decision.switchTo} is not available`
                    )
                )
            let next: SetPiece = current
            if (decision.switchTo) {
                const variantHistory = histories.get(targetExercise.id)
                const made = this.variantGoal(
                    targetExercise,
                    variantHistory,
                    decision,
                    nextWeekStart,
                    ids
                )
                if (!made.ok) return Result.err(made.error)
                next = made.value
            } else if (decision.change) {
                const revised = current.revise(
                    ids.next<'SetPiece'>('sp'),
                    decision.change,
                    {
                        validFrom: nextWeekStart,
                        source: 'rule',
                        reason: decision.reason,
                    },
                    targetExercise
                )
                if (!revised.ok) return Result.err(revised.error)
                next = revised.value
            }
            if (next !== current) {
                newGoals.push(next)
                const h =
                    histories.get(next.exerciseId) ??
                    new GoalHistory(next.exerciseId, [])
                histories = new Map(histories).set(
                    next.exerciseId,
                    h.append(next)
                )
            }
            replacement.set(week.goal.id, next.id)
            diffs.push({
                exerciseId: week.exercise.id,
                name: week.exercise.name,
                before,
                after: {
                    exerciseId: targetExercise.id,
                    name: targetExercise.name,
                    sets: next.sets,
                    target: next.target,
                },
                decision,
                changed:
                    next.exerciseId !== week.goal.exerciseId ||
                    !next.sameGoalAs(week.goal),
            })
        }

        const proposed = this.proposePlan(plan, nextWeekStart, replacement, ids)
        if (!proposed.ok) return Result.err(proposed.error)

        const plateaus = weeks.flatMap((week) => {
            const flag = this.plateau.detect(
                week.exercise,
                this.weeklyVolumes(
                    week.exercise.id,
                    plan.weekStart,
                    input.sessions
                ),
                Boolean(
                    week.exercise.progression.harderVariantId &&
                    byId.has(week.exercise.progression.harderVariantId)
                )
            )
            return flag ? [flag] : []
        })

        const suggestion = this.scheduleSuggestion(plan, adherence)
        return Result.ok(
            Object.freeze({
                weekStart: plan.weekStart,
                nextWeekStart,
                adherence,
                diffs: Object.freeze(diffs),
                newGoals: Object.freeze(newGoals),
                proposedPlan: proposed.value,
                ...(suggestion ? { scheduleSuggestion: suggestion } : {}),
                plateaus: Object.freeze(plateaus),
                weeks: Object.freeze(weeks),
            })
        )
    }

    /** Planned days with any training ÷ planned days. Minimal sessions count (spec). */
    adherence(plan: WeekPlan, sessions: readonly Session[]): AdherenceSummary {
        const planned = plan.plannedDates()
        const trainedDates = sessions
            .filter((s) => s.setLogs.length > 0 && plan.contains(s.date))
            .map((s) => s.date)
        const trained = new Set(trainedDates.map((d) => d.toString()))
        // Training on an unplanned day of the same week makes up for a missed planned day.
        const trainedDays = Math.min(trained.size, planned.length)
        return {
            plannedDays: planned.length,
            trainedDays,
            ratio: planned.length > 0 ? trainedDays / planned.length : 1,
            trainedWeekdays: Weekdays.normalize(
                trainedDates.map((d) => d.weekday())
            ),
        }
    }

    private indexPieces(
        histories: ReadonlyMap<ExerciseId, GoalHistory>
    ): Map<SetPieceId, SetPiece> {
        const out = new Map<SetPieceId, SetPiece>()
        for (const history of histories.values())
            for (const v of history.all()) out.set(v.id, v)
        return out
    }

    private exerciseWeeks(
        plan: WeekPlan,
        sessions: readonly Session[],
        pieces: Map<SetPieceId, SetPiece>,
        byId: Map<ExerciseId, Exercise>
    ): ExerciseWeek[] {
        const planned = new Map<SetPieceId, number>()
        for (const date of plan.plannedDates()) {
            for (const id of plan.setPiecesOnDate(date))
                planned.set(id, (planned.get(id) ?? 0) + 1)
        }
        const weekSessions = sessions.filter((s) => plan.contains(s.date))
        const weeks: ExerciseWeek[] = []
        for (const [id, days] of planned) {
            const goal = pieces.get(id)
            const exercise = goal ? byId.get(goal.exerciseId) : undefined
            if (!goal || !exercise) continue
            const withExercise = weekSessions.filter((s) =>
                s.setLogs.some((l) => l.exerciseId === exercise.id)
            )
            const rpes = withExercise.flatMap((s) =>
                s.rpe === undefined ? [] : [s.rpe as number]
            )
            weeks.push({
                weekStart: plan.weekStart,
                exercise,
                goal,
                plannedSets: goal.sets * days,
                logs: withExercise.flatMap((s) =>
                    s.setLogs.filter((l) => l.exerciseId === exercise.id)
                ),
                ...(rpes.length > 0 ? { rpe: Math.max(...rpes) } : {}),
                ...(() => {
                    const light = PainLights.worst(
                        withExercise.map((s) => s.light)
                    )
                    return light ? { light } : {}
                })(),
            })
        }
        return weeks
    }

    private weeklyVolumes(
        exerciseId: ExerciseId,
        weekStart: LocalDate,
        sessions: readonly Session[]
    ): number[] {
        const weeks = this.policy.trendWeeks
        return Array.from({ length: weeks }, (_, i) => {
            const start = weekStart.addDays(-7 * (weeks - 1 - i))
            const end = start.addDays(6)
            return sessions
                .filter((s) => s.date.isWithin(start, end))
                .flatMap((s) => s.setLogs)
                .filter((l) => l.exerciseId === exerciseId)
                .reduce((sum, l) => sum + l.achieved, 0)
        })
    }

    private variantGoal(
        exercise: Exercise,
        history: GoalHistory | undefined,
        decision: ProgressionDecision,
        validFrom: LocalDate,
        ids: IdGenerator
    ): Result<SetPiece, ValidationError> {
        const current = history?.currentAt(validFrom) ?? history?.latest()
        const meta = {
            validFrom,
            source: 'rule' as const,
            reason: decision.reason,
        }
        if (current) {
            // An easier variant keeps its own last goal; a harder one starts at the floor.
            const change =
                decision.action === 'switchEasier'
                    ? {}
                    : (decision.change ?? {})
            if (
                Object.keys(change).length === 0 &&
                current.isCompatibleWith(exercise)
            )
                return Result.ok(current)
            return current.revise(
                ids.next<'SetPiece'>('sp'),
                change,
                meta,
                exercise
            )
        }
        const target =
            decision.change?.target ??
            (exercise.isMotionCapable()
                ? { type: 'reps', reps: exercise.progression.repFloor }
                : { type: 'time', seconds: 20 })
        const shape = { sets: decision.change?.sets ?? 2, restSec: 45, ...meta }
        if (target.type === 'reps') {
            if (!exercise.isMotionCapable())
                return SetPiece.forTime(
                    ids.next<'SetPiece'>('sp'),
                    exercise,
                    20,
                    shape
                )
            return SetPiece.forReps(
                ids.next<'SetPiece'>('sp'),
                exercise,
                target.reps,
                shape
            )
        }
        return SetPiece.forTime(
            ids.next<'SetPiece'>('sp'),
            exercise,
            target.seconds,
            shape
        )
    }

    private proposePlan(
        plan: WeekPlan,
        weekStart: LocalDate,
        replacement: Map<SetPieceId, SetPieceId | null>,
        ids: IdGenerator
    ): Result<WeekPlan, ValidationError> {
        const days = emptyWeekDays()
        for (const day of Weekdays.normalize(
            Object.keys(plan.days) as Weekday[]
        )) {
            const next: SetPieceId[] = []
            for (const id of plan.setPiecesOn(day)) {
                const to = replacement.has(id) ? replacement.get(id) : id
                if (to && !next.includes(to)) next.push(to)
            }
            days[day] = next
        }
        return WeekPlan.create({
            id: ids.next<'WeekPlan'>('plan'),
            weekStart,
            days,
            status: 'proposed',
            rationale: '지난주 기록으로 정한 다음 주 목표예요.',
        })
    }

    private scheduleSuggestion(
        plan: WeekPlan,
        adherence: AdherenceSummary
    ): ScheduleSuggestion | undefined {
        if (
            adherence.ratio >= this.policy.consistencyMin ||
            adherence.plannedDays <= 1
        )
            return undefined
        const toDays = Math.max(
            1,
            Math.min(
                adherence.plannedDays - 1,
                Math.max(adherence.trainedDays, 1)
            )
        )
        // Keep the days the user actually trained on, then the other planned days.
        const used = adherence.trainedWeekdays
        const ranked = [
            ...used,
            ...plan.plannedDays().filter((d) => !used.includes(d)),
        ]
        const days = Weekdays.normalize(ranked.slice(0, toDays))
        return {
            fromDays: adherence.plannedDays,
            toDays,
            days,
            reason: `주 ${adherence.plannedDays}일 대신 ${toDays}일로 줄일까요?`,
        }
    }
}
