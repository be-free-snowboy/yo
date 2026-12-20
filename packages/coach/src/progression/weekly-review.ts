import {
    DomainError,
    InvariantViolation,
    GoalHistory,
    Result,
    SetPiece,
    ValidationError,
    WeekPlan,
    WEEKDAYS,
    Weekdays,
    emptyWeekDays,
    type BodyArea,
    type Equipment,
    type Exercise,
    type ExerciseId,
    type IdGenerator,
    type LocalDate,
    type Session,
    type SetLog,
    type SetPieceId,
    type Target,
    type Weekday,
} from '@yo/domain'
import { ReadinessAssessor } from '../wellbeing/readiness'
import { PainLights, WeekMetrics, type ExerciseWeek } from './exercise-week'
import { GoalTrend } from './goal-trend'
import { PlateauDetector, type PlateauFlag } from './plateau'
import { DEFAULT_PROGRESSION_POLICY, type ProgressionPolicy } from './policy'
import { RuleChain, type ProgressionDecision } from './rules'

export interface ReviewInput {
    /** The week being reviewed. */
    readonly plan: WeekPlan
    /** The plan of the week before, for "two weeks running" rules and paused exercises. */
    readonly previousPlan?: WeekPlan
    readonly exercises: readonly Exercise[]
    readonly histories: ReadonlyMap<ExerciseId, GoalHistory>
    /** Sessions of the reviewed week and of the weeks before (for trends). */
    readonly sessions: readonly Session[]
    /**
     * Training days to lay next week out on, instead of copying the reviewed week's days.
     * Given after a partial first week (onboarding mid-week) or when the available days
     * changed, so a short start never becomes the permanent schedule. Every exercise of
     * next week is placed on each of these days.
     */
    readonly layoutDays?: readonly Weekday[]
    /**
     * Exercises the user archived ("보관"): they leave next week's plan with a "remove"
     * line, and a paused one never comes back. Their history stays for reports.
     */
    readonly archived?: ReadonlySet<ExerciseId>
    /**
     * Exercises the user registered that no plan holds yet (trial #4, E1). Each joins
     * next week on every training day with its current goal and a stated reason.
     */
    readonly added?: readonly ExerciseId[]
    /**
     * Whole weeks since the user last trained, counted to the day the review is done.
     * At `policy.longBreakWeeks` or more, next week starts at the recovery level
     * (trial #4, I1).
     */
    readonly weeksAway?: number
    /**
     * The user's current sore areas and equipment from 설정 (trial #5, P6). Exercises
     * that load a sore area or need missing equipment switch to an easier variant that
     * fits, or leave next week (`SoreAreaRule`, `EquipmentRule`); a paused exercise that
     * no longer fits does not come back.
     */
    readonly soreAreas?: readonly BodyArea[]
    readonly equipment?: readonly Equipment[]
}

/** One line of the "무엇이 왜 바뀌었는지" comparison screen. */
export interface GoalDiff {
    readonly exerciseId: ExerciseId
    readonly name: string
    /** Absent for an exercise coming back after a pause (it was not planned this week). */
    readonly before?: { readonly sets: number; readonly target: Target }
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
    /**
     * Set when every exercise had to stop for pain and the proposal is empty. The coach
     * must not go silent (trial #2, M8): the application builds a gentle restart week
     * (FirstWeekPlanner without the painful exercises) and shows this reason.
     */
    readonly restart?: {
        readonly reason: string
        readonly excluded: readonly ExerciseId[]
    }
    readonly plateaus: readonly PlateauFlag[]
    readonly weeks: readonly ExerciseWeek[]
}

/** A freshly made goal version that must be stored on acceptance. */
const wrap = (r: Result<SetPiece, ValidationError>) =>
    r.map((piece) => ({ piece, isNew: true }))

const ADDED_REASON = '새로 등록한 운동을 다음 주부터 넣어요.'

/** Rules a user's own goal edit never overrides: pain and the 설정 conditions. */
const CONDITION_RULES: ReadonlySet<string> = new Set([
    'pain-red',
    'sore-area',
    'equipment',
])

const ARCHIVED_REASON = '보관한 운동이라 다음 주 계획에서 빼요.'

const RESUME_REASON =
    '통증으로 쉬었던 운동을 가볍게 다시 시작해요. 다시 아프면 멈추고 전문가와 상담하세요.'

/**
 * Builds next week's proposal from last week (spec "주간 리뷰"): the rule chain decides
 * per exercise, the composer turns decisions into new goal *versions* (invariant 4) and a
 * proposed plan with the same day layout, plus the diff the user reviews. Nothing changes
 * until the user accepts. Never throws: domain invariant failures come back as
 * `review.failed`.
 */
export class WeeklyReviewComposer {
    private readonly chain: RuleChain
    private readonly plateau: PlateauDetector
    private readonly readiness = new ReadinessAssessor()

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
        try {
            return this.composeUnsafe(input, ids)
        } catch (error) {
            if (
                error instanceof DomainError ||
                error instanceof InvariantViolation
            )
                return Result.err(
                    new ValidationError('review.failed', error.message)
                )
            throw error
        }
    }

    private composeUnsafe(
        input: ReviewInput,
        ids: IdGenerator
    ): Result<WeeklyReview, ValidationError> {
        const { plan } = input
        const nextWeekStart = plan.weekStart.addDays(7)
        const byId = new Map(input.exercises.map((e) => [e.id, e]))
        const pieces = this.indexPieces(input.histories)
        const adherence = this.adherence(plan, input.sessions)
        const previousAdherence = input.previousPlan
            ? this.adherence(input.previousPlan, input.sessions).ratio
            : undefined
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
        const histories = new Map(input.histories)
        const historyOf = (id: ExerciseId) =>
            histories.get(id) ?? new GoalHistory(id, [])
        const remember = (piece: SetPiece) => {
            newGoals.push(piece)
            histories.set(
                piece.exerciseId,
                historyOf(piece.exerciseId).append(piece)
            )
        }

        const trainedEver = new Set(
            input.sessions.flatMap((s) => s.setLogs.map((l) => l.exerciseId))
        )
        for (const id of plan.allSetPieceIds()) {
            const piece = pieces.get(id)
            if (piece && input.archived?.has(piece.exerciseId))
                replacement.set(id, null)
        }
        for (const week of weeks) {
            if (input.archived?.has(week.exercise.id)) {
                if (diffs.some((d) => d.exerciseId === week.exercise.id))
                    continue
                diffs.push({
                    exerciseId: week.exercise.id,
                    name: week.exercise.name,
                    before: { sets: week.goal.sets, target: week.goal.target },
                    decision: {
                        exerciseId: week.exercise.id,
                        ruleId: 'archived',
                        action: 'remove',
                        reason: ARCHIVED_REASON,
                    },
                    changed: true,
                })
                continue
            }
            const history =
                historyOf(week.exercise.id).all().length > 0
                    ? historyOf(week.exercise.id)
                    : new GoalHistory(week.exercise.id, [week.goal])
            const previous = previousWeeks.find(
                (w) => w.exercise.id === week.exercise.id
            )
            const metrics = WeekMetrics.of(week, this.policy.assumedRpe)
            const ruled = this.chain.decide({
                week,
                previous,
                metrics,
                previousMetrics: previous
                    ? WeekMetrics.of(previous, this.policy.assumedRpe)
                    : undefined,
                trend: new GoalTrend(history),
                adherence: adherence.ratio,
                ...(previousAdherence !== undefined
                    ? { previousAdherence }
                    : {}),
                policy: this.policy,
                exerciseById: (id) => byId.get(id),
                ...(input.weeksAway !== undefined
                    ? { weeksAway: input.weeksAway }
                    : {}),
                trainedBefore: trainedEver.has(week.exercise.id),
                ...(input.soreAreas ? { soreAreas: input.soreAreas } : {}),
                ...(input.equipment ? { equipment: input.equipment } : {}),
            })
            // The user's own goal for next week: the version in effect on its first day
            // (the latest edit wins), when the user made it for next week (trial #3, N6).
            const inEffect = history.currentAt(nextWeekStart)
            const userEdit =
                inEffect &&
                inEffect.source === 'user' &&
                !inEffect.validFrom.isBefore(nextWeekStart)
                    ? inEffect
                    : undefined
            const before = { sets: week.goal.sets, target: week.goal.target }
            let current =
                userEdit ?? history.currentAt(nextWeekStart) ?? week.goal
            let decision: ProgressionDecision = ruled

            // A user's own edit is respected, except against pain (trial #2, M5): red
            // always wins, and with yellow an edit that adds volume falls back to the
            // goal of this week. A sore area or missing equipment wins too (P6).
            if (userEdit && !CONDITION_RULES.has(ruled.ruleId)) {
                if (
                    metrics.light === 'yellow' &&
                    userEdit.volume() > week.goal.volume()
                ) {
                    decision = {
                        ...ruled,
                        ruleId: 'user-edit-held',
                        action: 'hold',
                        reason: '통증이 남아 있어서 올린 목표 대신 지금 목표를 유지해요.',
                        change: {
                            sets: week.goal.sets,
                            target: week.goal.target,
                        },
                    }
                } else {
                    decision = {
                        exerciseId: week.exercise.id,
                        ruleId: 'user-edit',
                        action: 'hold',
                        reason: '직접 바꾼 목표를 그대로 써요.',
                    }
                }
            }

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

            const target = decision.switchTo
                ? byId.get(decision.switchTo)
                : week.exercise
            if (!target)
                return Result.err(
                    new ValidationError(
                        'review.variant_missing',
                        `Variant ${decision.switchTo} is not available`
                    )
                )
            let next: SetPiece = current
            if (decision.switchTo) {
                const made = this.variantGoal(
                    target,
                    histories.get(target.id),
                    decision,
                    nextWeekStart,
                    ids
                )
                if (!made.ok) return Result.err(made.error)
                next = made.value.piece
                if (made.value.isNew) remember(next)
            } else {
                // Invariant 3 at scheduling time: a reps goal whose template was removed
                // becomes a timed goal for this exercise only (trial #2, m10).
                if (!current.isCompatibleWith(target)) {
                    const converted = history.convertToTimed(
                        current,
                        ids.next<'SetPiece'>('sp'),
                        {
                            validFrom: nextWeekStart,
                            source: 'rule',
                            reason: '동작 등록이 없어서 시간 목표로 바꿨어요.',
                        },
                        target
                    )
                    if (!converted.ok) return Result.err(converted.error)
                    remember(converted.value)
                    current = converted.value
                    next = current
                    decision = {
                        exerciseId: target.id,
                        ruleId: 'template-removed',
                        action: 'hold',
                        reason: '동작 등록이 없어서 시간 목표로 바꿨어요.',
                    }
                }
                if (decision.change) {
                    const revised = historyOf(target.id).revise(
                        current,
                        ids.next<'SetPiece'>('sp'),
                        decision.change,
                        {
                            validFrom: nextWeekStart,
                            source: 'rule',
                            reason: decision.reason,
                        },
                        target
                    )
                    if (!revised.ok) return Result.err(revised.error)
                    next = revised.value
                    remember(next)
                }
            }
            replacement.set(week.goal.id, next.id)
            diffs.push({
                exerciseId: week.exercise.id,
                name: week.exercise.name,
                before,
                after: {
                    exerciseId: target.id,
                    name: target.name,
                    sets: next.sets,
                    target: next.target,
                },
                decision,
                changed:
                    next.exerciseId !== week.goal.exerciseId ||
                    !next.sameGoalAs(week.goal),
            })
        }

        const resumed = this.resumePaused(
            input,
            weeks,
            historyOf,
            byId,
            nextWeekStart,
            ids
        )
        if (!resumed.ok) return Result.err(resumed.error)
        for (const r of resumed.value.resumed) {
            remember(r.piece)
            diffs.push(r.diff)
        }

        const added = this.addedPieces(
            input,
            weeks,
            byId,
            historyOf,
            nextWeekStart
        )
        for (const a of added) diffs.push(a.diff)

        const proposed = this.proposePlan(
            plan,
            nextWeekStart,
            replacement,
            resumed.value.resumed,
            ids,
            input.layoutDays,
            added.map((a) => a.piece.id)
        )
        if (!proposed.ok) return Result.err(proposed.error)

        const plateaus = weeks.flatMap((week) => {
            const harder = week.exercise.progression.harderVariantId
            const flag = this.plateau.detect(
                week.exercise,
                this.weeklyVolumes(
                    week.exercise.id,
                    plan.weekStart,
                    input.sessions
                ),
                Boolean(harder && byId.has(harder))
            )
            return flag ? [flag] : []
        })

        // A re-laid week (partial first week, changed available days) starts a new
        // schedule, so last week's adherence says nothing about it.
        const relaid =
            input.layoutDays !== undefined &&
            !sameDays(input.layoutDays, plan.plannedDays())
        const suggestion = relaid
            ? undefined
            : this.scheduleSuggestion(plan, adherence)
        const empty =
            proposed.value.allSetPieceIds().length === 0 && weeks.length > 0
        const forPain = diffs.some(
            (d) =>
                d.decision.action === 'remove' &&
                d.decision.ruleId === 'pain-red'
        )
        return Result.ok(
            Object.freeze({
                weekStart: plan.weekStart,
                nextWeekStart,
                adherence,
                diffs: Object.freeze(diffs),
                newGoals: Object.freeze(newGoals),
                proposedPlan: proposed.value,
                ...(suggestion ? { scheduleSuggestion: suggestion } : {}),
                ...(empty
                    ? {
                          restart: {
                              reason: forPain
                                  ? '통증 때문에 이번 계획의 운동을 모두 쉬어요. 아프지 않은 가벼운 운동으로 다시 짤게요.'
                                  : '계획에 남은 운동이 없어요. 가벼운 운동으로 다시 짤게요.',
                              // Removed now, and still paused from earlier red
                              // weeks: the restart week must leave both out (N2).
                              excluded: Object.freeze([
                                  ...new Set([
                                      ...diffs
                                          .filter(
                                              (d) =>
                                                  d.decision.action === 'remove'
                                          )
                                          .map((d) => d.exerciseId),
                                      ...resumed.value.stillPaused,
                                  ]),
                              ]),
                          },
                      }
                    : {}),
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

    /**
     * Exercises paused by the pain light come back, gently, after a week without a red
     * light (trial #2, M8): at the recovery level, on the days they were trained.
     *
     * "Paused" is derived from the sessions, not from last week's plan alone: an
     * exercise whose most recent session was red and that is not planned now (nor its
     * easier variant) stays paused until a pain-free week, however many weeks that takes.
     * A red on another exercise only postpones the return (trial #3, N2).
     */
    private resumePaused(
        input: ReviewInput,
        weeks: readonly ExerciseWeek[],
        historyOf: (id: ExerciseId) => GoalHistory,
        byId: Map<ExerciseId, Exercise>,
        validFrom: LocalDate,
        ids: IdGenerator
    ): Result<
        {
            resumed: { piece: SetPiece; diff: GoalDiff; days: Weekday[] }[]
            stillPaused: ExerciseId[]
        },
        ValidationError
    > {
        const inPlan = new Set(weeks.map((w) => w.exercise.id))
        const paused = this.pausedExercises(input, inPlan, byId)
        const redThisWeek = weeks.some((w) => w.light === 'red')
        if (redThisWeek)
            return Result.ok({
                resumed: [],
                stillPaused: paused.map((p) => p.exercise.id),
            })
        const out: { piece: SetPiece; diff: GoalDiff; days: Weekday[] }[] = []
        const stillPaused: ExerciseId[] = []
        for (const { exercise, days } of paused) {
            const history = historyOf(exercise.id)
            const base = history.currentAt(validFrom) ?? history.latest()
            if (!base) {
                stillPaused.push(exercise.id)
                continue
            }
            const amount = Math.max(
                1,
                Math.round(base.amount * this.policy.deloadKeep)
            )
            const decision: ProgressionDecision = {
                exerciseId: exercise.id,
                ruleId: 'resume-after-pain',
                action: 'resume',
                reason: RESUME_REASON,
            }
            const change = {
                target:
                    base.target.type === 'reps'
                        ? { type: 'reps' as const, reps: amount }
                        : { type: 'time' as const, seconds: amount },
            }
            const piece = base.isCompatibleWith(exercise)
                ? history.revise(
                      base,
                      ids.next<'SetPiece'>('sp'),
                      change,
                      { validFrom, source: 'rule', reason: RESUME_REASON },
                      exercise
                  )
                : history.convertToTimed(
                      base,
                      ids.next<'SetPiece'>('sp'),
                      { validFrom, source: 'rule', reason: RESUME_REASON },
                      exercise
                  )
            if (!piece.ok) return Result.err(piece.error)
            out.push({
                piece: piece.value,
                days,
                diff: {
                    exerciseId: exercise.id,
                    name: exercise.name,
                    after: {
                        exerciseId: exercise.id,
                        name: exercise.name,
                        sets: piece.value.sets,
                        target: piece.value.target,
                    },
                    decision,
                    changed: true,
                },
            })
        }
        return Result.ok({ resumed: out, stillPaused })
    }

    /**
     * Exercises not planned now (nor their easier variant) whose most recent session was
     * red for them, with the weekdays they were trained in that last week.
     */
    private pausedExercises(
        input: ReviewInput,
        inPlan: ReadonlySet<ExerciseId>,
        byId: Map<ExerciseId, Exercise>
    ): { exercise: Exercise; days: Weekday[] }[] {
        const sessions = input.sessions.toSorted(
            (a, b) => a.date.compare(b.date) || a.startedAt - b.startedAt
        )
        const out: { exercise: Exercise; days: Weekday[] }[] = []
        for (const exercise of byId.values()) {
            if (input.archived?.has(exercise.id)) continue
            // A paused exercise that no longer fits the user's conditions stays out.
            if (
                (input.soreAreas &&
                    exercise.isContraindicatedFor(input.soreAreas)) ||
                (input.equipment && !exercise.isDoableWith(input.equipment))
            )
                continue
            const easier = exercise.progression.easierVariantId
            if (inPlan.has(exercise.id) || (easier && inPlan.has(easier)))
                continue
            const withIt = sessions.filter((s) =>
                s.setLogs.some((l) => l.exerciseId === exercise.id)
            )
            const last = withIt.at(-1)
            if (!last || last.lightFor(exercise.id) !== 'red') continue
            const from = last.date.addDays(-6)
            const fromPlan = input.previousPlan
                ? input.previousPlan
                      .plannedDays()
                      .filter((d) =>
                          input
                              .previousPlan!.setPiecesOn(d)
                              .some(
                                  (id) =>
                                      versionsOf(
                                          input.histories,
                                          exercise.id
                                      )?.some((v) => v.id === id) ?? false
                              )
                      )
                : []
            const trained = Weekdays.normalize(
                withIt
                    .filter((s) => !s.date.isBefore(from))
                    .map((s) => s.date.weekday())
            )
            out.push({
                exercise,
                days: fromPlan.length > 0 ? fromPlan : trained,
            })
        }
        return out
    }

    private indexPieces(
        histories: ReadonlyMap<ExerciseId, GoalHistory>
    ): Map<SetPieceId, SetPiece> {
        const out = new Map<SetPieceId, SetPiece>()
        for (const history of histories.values())
            for (const v of history.all()) out.set(v.id, v)
        return out
    }

    /** A session is a normal day: not the 5-minute version and readiness not lowered. */
    private isFullDay(session: Session): boolean {
        if (session.minimal) return false
        return (
            !session.readiness ||
            this.readiness.assess(session.readiness).level === 'good'
        )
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
            const logs: SetLog[] = []
            const adjusted: SetLog[] = []
            const fullDays = new Set<string>()
            for (const s of withExercise) {
                for (const l of s.setLogs) {
                    if (l.exerciseId !== exercise.id) continue
                    const evidence =
                        this.isFullDay(s) &&
                        !l.adjusted &&
                        l.target >= goal.amount &&
                        l.setPieceId === goal.id
                    if (evidence) {
                        logs.push(l)
                        fullDays.add(s.date.toString())
                    } else adjusted.push(l)
                }
            }
            const rpes = withExercise.flatMap((s) =>
                s.rpe === undefined ? [] : [s.rpe as number]
            )
            const light =
                withExercise.length > 0
                    ? PainLights.worst(
                          withExercise.map((s) => s.lightFor(exercise.id))
                      )
                    : this.lateRed(plan, sessions, exercise.id)
            weeks.push({
                weekStart: plan.weekStart,
                exercise,
                goal,
                plannedDays: days,
                plannedSets: goal.sets * days,
                logs,
                adjustedLogs: adjusted,
                trainedDays: fullDays.size,
                ...(rpes.length > 0 ? { rpe: Math.max(...rpes) } : {}),
                ...(light ? { light } : {}),
            })
        }
        return weeks
    }

    /**
     * A red light that arrived after this week was planned: the exercise's latest
     * session in the week before was red for it (the next-morning answer to a workout
     * on the week's last day, or a workout after the review was decided). Had the
     * review known it, the exercise would not be planned (red always wins), so it was
     * held back this week (`PainPauses`) and must leave next week like any red one.
     */
    private lateRed(
        plan: WeekPlan,
        sessions: readonly Session[],
        exerciseId: ExerciseId
    ): 'red' | undefined {
        const before = plan.weekStart.addDays(-7)
        const last = sessions
            .filter(
                (s) =>
                    s.date.isBefore(plan.weekStart) &&
                    !s.date.isBefore(before) &&
                    s.setLogs.some((l) => l.exerciseId === exerciseId)
            )
            .toSorted(
                (a, b) => a.date.compare(b.date) || a.startedAt - b.startedAt
            )
            .at(-1)
        return last?.lightFor(exerciseId) === 'red' ? 'red' : undefined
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

    /** The variant's goal for next week; `isNew` only for a version that must be stored (B1). */
    private variantGoal(
        exercise: Exercise,
        history: GoalHistory | undefined,
        decision: ProgressionDecision,
        validFrom: LocalDate,
        ids: IdGenerator
    ): Result<{ piece: SetPiece; isNew: boolean }, ValidationError> {
        const current = history?.currentAt(validFrom) ?? history?.latest()
        const meta = {
            validFrom,
            source: 'rule' as const,
            reason: decision.reason,
        }
        if (history && current) {
            // An easier variant keeps its own last goal; a harder one starts at the floor.
            if (!current.isCompatibleWith(exercise))
                return wrap(
                    history.convertToTimed(
                        current,
                        ids.next<'SetPiece'>('sp'),
                        meta,
                        exercise
                    )
                )
            const change =
                decision.action === 'switchEasier'
                    ? {}
                    : (decision.change ?? {})
            if (Object.keys(change).length === 0)
                return Result.ok({ piece: current, isNew: false })
            return wrap(
                history.revise(
                    current,
                    ids.next<'SetPiece'>('sp'),
                    change,
                    meta,
                    exercise
                )
            )
        }
        const target: Target =
            decision.change?.target ??
            (exercise.isMotionCapable()
                ? { type: 'reps', reps: exercise.progression.repFloor }
                : { type: 'time', seconds: 20 })
        const shape = { sets: decision.change?.sets ?? 2, restSec: 45, ...meta }
        if (target.type === 'reps' && exercise.isMotionCapable())
            return wrap(
                SetPiece.forReps(
                    ids.next<'SetPiece'>('sp'),
                    exercise,
                    target.reps,
                    shape
                )
            )
        const seconds =
            target.type === 'time'
                ? target.seconds
                : Math.max(10, target.reps * 3)
        return wrap(
            SetPiece.forTime(
                ids.next<'SetPiece'>('sp'),
                exercise,
                seconds,
                shape
            )
        )
    }

    private proposePlan(
        plan: WeekPlan,
        weekStart: LocalDate,
        replacement: Map<SetPieceId, SetPieceId | null>,
        resumed: readonly { piece: SetPiece; days: Weekday[] }[],
        ids: IdGenerator,
        layoutDays?: readonly Weekday[],
        added: readonly SetPieceId[] = []
    ): Result<WeekPlan, ValidationError> {
        const days = emptyWeekDays()
        const next = (id: SetPieceId): SetPieceId | null | undefined =>
            replacement.has(id) ? replacement.get(id) : id
        if (layoutDays && layoutDays.length > 0) {
            // Every exercise of next week, in order of first appearance, on each layout day.
            const all: SetPieceId[] = []
            for (const day of plan.plannedDays())
                for (const id of plan.setPiecesOn(day)) {
                    const to = next(id)
                    if (to && !all.includes(to)) all.push(to)
                }
            for (const r of resumed)
                if (!all.includes(r.piece.id)) all.push(r.piece.id)
            for (const day of Weekdays.normalize(layoutDays))
                days[day] = [...all]
        } else {
            for (const day of Weekdays.normalize(
                Object.keys(plan.days) as Weekday[]
            )) {
                const pieces: SetPieceId[] = []
                for (const id of plan.setPiecesOn(day)) {
                    const to = next(id)
                    if (to && !pieces.includes(to)) pieces.push(to)
                }
                days[day] = pieces
            }
            // An exercise back from a pain pause follows the current schedule (found by
            // the e2e journeys): its former days where they are still training days,
            // then the schedule's other days, as often as it was trained before — never
            // a day the schedule no longer has. With nothing else left to train, its
            // former days stand.
            const training = WEEKDAYS.filter((d) => days[d].length > 0)
            for (const r of resumed) {
                const onSchedule =
                    training.length === 0
                        ? Weekdays.normalize(r.days)
                        : Weekdays.normalize(
                              [
                                  ...training.filter((d) => r.days.includes(d)),
                                  ...training.filter(
                                      (d) => !r.days.includes(d)
                                  ),
                              ].slice(0, Math.max(1, r.days.length))
                          )
                for (const day of onSchedule)
                    if (!days[day].includes(r.piece.id))
                        days[day] = [...days[day], r.piece.id]
            }
        }
        if (added.length > 0) {
            // New exercises go on every training day of next week (or of this week's
            // layout when nothing else is left).
            let training = WEEKDAYS.filter((d) => days[d].length > 0)
            if (training.length === 0)
                training =
                    layoutDays && layoutDays.length > 0
                        ? Weekdays.normalize(layoutDays)
                        : plan.plannedDays()
            for (const day of training)
                days[day] = [
                    ...days[day],
                    ...added.filter((id) => !days[day].includes(id)),
                ]
        }
        return WeekPlan.create({
            id: ids.next<'WeekPlan'>('plan'),
            weekStart,
            days,
            status: 'proposed',
            rationale: '지난주 기록으로 정한 다음 주 목표예요.',
        })
    }

    /** Newly registered exercises with the goal they start next week with. */
    private addedPieces(
        input: ReviewInput,
        weeks: readonly ExerciseWeek[],
        byId: Map<ExerciseId, Exercise>,
        historyOf: (id: ExerciseId) => GoalHistory,
        nextWeekStart: LocalDate
    ): { piece: SetPiece; diff: GoalDiff }[] {
        const out: { piece: SetPiece; diff: GoalDiff }[] = []
        const planned = new Set(weeks.map((w) => w.exercise.id))
        for (const id of new Set(input.added ?? [])) {
            const exercise = byId.get(id)
            if (!exercise || planned.has(id) || input.archived?.has(id))
                continue
            const history = historyOf(id)
            const piece = history.currentAt(nextWeekStart) ?? history.latest()
            if (!piece || !piece.isCompatibleWith(exercise)) continue
            out.push({
                piece,
                diff: {
                    exerciseId: id,
                    name: exercise.name,
                    after: {
                        exerciseId: id,
                        name: exercise.name,
                        sets: piece.sets,
                        target: piece.target,
                    },
                    decision: {
                        exerciseId: id,
                        ruleId: 'added',
                        action: 'add',
                        reason: ADDED_REASON,
                    },
                    changed: true,
                },
            })
        }
        return out
    }

    private scheduleSuggestion(
        plan: WeekPlan,
        adherence: AdherenceSummary
    ): ScheduleSuggestion | undefined {
        const floor = this.policy.minScheduleDays
        if (
            adherence.ratio >= this.policy.consistencyMin ||
            adherence.plannedDays <= floor
        )
            return undefined
        // Toward the days actually trained, but never below the floor: one day a week
        // is too little to make progress (ACSM: two or more days a week).
        const toDays = Math.max(
            floor,
            Math.min(adherence.plannedDays - 1, adherence.trainedDays)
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

function sameDays(a: readonly Weekday[], b: readonly Weekday[]): boolean {
    const x = Weekdays.normalize(a)
    const y = Weekdays.normalize(b)
    return x.length === y.length && x.every((d, i) => d === y[i])
}

function versionsOf(
    histories: ReadonlyMap<ExerciseId, GoalHistory>,
    id: ExerciseId
): readonly SetPiece[] | undefined {
    return histories.get(id)?.all()
}
