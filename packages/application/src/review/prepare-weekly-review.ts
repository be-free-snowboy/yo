import { AiPlanningService, type AiFallbackReason } from '@yo/ai'
import {
    DEFAULT_PROGRESSION_POLICY,
    FirstWeekPlanner,
    progressionPolicyFor,
    WeeklyFeedbackComposer,
    WeeklyReviewComposer,
    type ReviewInput,
    type Rings,
    type WeeklyFeedback,
    type WeeklyReview,
} from '@yo/coach'
import {
    ExerciseLibrary,
    Result,
    WeekPlan,
    emptyWeekDays,
    libraryExerciseId,
    type Clock,
    type DomainError,
    type Exercise,
    type ExerciseId,
    type GoalHistory,
    type IdGenerator,
    LocalDate,
    type MotionTemplate,
    type PlanId,
    type SetPiece,
    type SetPieceId,
    type UserProfile,
    type Weekday,
    Weekdays,
    WEEKDAYS,
} from '@yo/domain'
import type { LlmClientFactory } from '../ports/llm'
import { isAiProvider } from '../ports/llm'
import type { Repositories } from '../ports/repositories'
import { ApplicationError, AppErrors } from '../shared/errors'
import { PendingExercises } from '../shared/pending-exercises'
import { SettingKeys } from '../shared/setting-keys'
import type { Outcome, UseCase } from '../shared/use-case'
import { ReviewContextLoader, type ReviewContext } from './review-context'
import { WeeklyReviewSchedule } from './weekly-review-schedule'

/**
 * Next week's proposal as the 주간 리뷰 screen shows it. Nothing is stored until the
 * user accepts it (`AcceptWeeklyReview`) or keeps this week's goals
 * (`KeepCurrentGoals`). To change a goal first, use `EditGoal` with
 * `effectiveFrom: weekStart`, then prepare the review again: the rule engine keeps the
 * user's own goal (except against pain).
 */
export interface ReviewProposal {
    readonly reviewedPlanId: PlanId
    /** Start of the proposed week. */
    readonly weekStart: LocalDate
    /** The rule engine's review: diffs with one-line reasons, adherence, plateaus. */
    readonly review: WeeklyReview
    /** The proposed plan (status `proposed`). */
    readonly plan: WeekPlan
    /** Goal versions to store on acceptance (invariant 4). */
    readonly newGoals: readonly SetPiece[]
    /** Only for a restart week: library exercises and templates the user did not have. */
    readonly newExercises: readonly Exercise[]
    readonly newTemplates: readonly MotionTemplate[]
    /** Rings of the reviewed week. */
    readonly rings: Rings
    /** Three sentences (AI-worded when connected) plus one line per exercise. */
    readonly feedback: WeeklyFeedback
    readonly source: 'rules' | 'ai'
    /** Why the rule engine's plan was used although AI is connected. */
    readonly aiFallback?: AiFallbackReason['kind']
    /** Model-written reason per exercise (AI only). */
    readonly aiReasons: ReadonlyMap<ExerciseId, string>
    /**
     * Set when next week is laid on the steady training days instead of the reviewed
     * week's (a partial first week, or days no longer available; trial #3, N4). Keeping
     * the current goals uses these days too.
     */
    readonly layoutDays?: readonly Weekday[]
    /**
     * Set when the user comes back after more than a week away: the proposal starts in
     * the current week, from today, instead of in a week already past. Deciding the
     * review records this day as the start of the schedule.
     */
    readonly startsScheduleOn?: LocalDate
    /** Every exercise stopped for pain: a gentle restart week without them. */
    readonly restart?: {
        readonly reason: string
        readonly excluded: readonly ExerciseId[]
    }
}

export interface PrepareReviewInput {
    /** Ask the connected AI to place the week and word the feedback (default true). */
    readonly useAi?: boolean
}

type Deps = {
    readonly repos: Pick<
        Repositories,
        | 'plans'
        | 'exercises'
        | 'setPieces'
        | 'sessions'
        | 'profile'
        | 'settings'
    >
    readonly clock: Clock
    readonly ids: IdGenerator
    /** Absent: AI planning is not available in this build. */
    readonly llm?: LlmClientFactory
}

/** The date of `day` in the week starting `start`. */
function dayDate(start: LocalDate, day: Weekday): LocalDate {
    return start.addDays(
        (Weekdays.index(day) - Weekdays.index(start.weekday()) + 7) % 7
    )
}

const COMEBACK_REASON = '다시 시작해요. 이번 주는 남은 날부터 해요.'
const LATE_REASON = '리뷰가 늦어져서 이번 주는 남은 날부터 해요.'

/**
 * "주간 리뷰" (spec flow 4): on the week's last day, the rule engine reviews the week
 * (WeeklyReviewComposer) and proposes next week with explained changes; the connected
 * AI may re-place it and word the feedback, never exceeding the rule engine
 * (AiPlanningService falls back to the rules on any failure). If every exercise had to
 * stop for pain, a gentle restart week is built without them (FirstWeekPlanner), so the
 * coach never goes silent.
 */
export class PrepareWeeklyReview implements UseCase<
    PrepareReviewInput,
    ReviewProposal
> {
    private readonly schedule: WeeklyReviewSchedule
    private readonly loader: ReviewContextLoader
    private readonly feedback = new WeeklyFeedbackComposer()

    constructor(private readonly deps: Deps) {
        this.schedule = new WeeklyReviewSchedule(deps.repos.plans)
        this.loader = new ReviewContextLoader(deps.repos)
    }

    async execute(input: PrepareReviewInput = {}): Outcome<ReviewProposal> {
        const proposed = await this.propose(input)
        if (!proposed.ok) return proposed
        const profile = await this.deps.repos.profile.get()
        return profile
            ? this.comeback(proposed.value, profile)
            : Result.err(AppErrors.notOnboarded())
    }

    /**
     * Back after more than a week away: the review still describes the week that was
     * planned, but next week has already gone by. The proposal moves to the current week
     * and keeps only the days from today on (or starts next week when none is left),
     * so nobody is asked to review a string of empty weeks one by one.
     *
     * A review done late within the proposed week itself (Sunday's review on Thursday)
     * is the same case in small (trial #4, D1): the days already gone had no plan to
     * train, so they are dropped and the week counts from today as a partial week —
     * never as days the user missed, which would hold every goal and ask for fewer days.
     */
    private comeback(
        proposal: ReviewProposal,
        profile: UserProfile
    ): Result<ReviewProposal, DomainError> {
        const today = this.deps.clock.today()
        const thisWeek = today.startOfWeek(profile.weekStartsOn)
        // Not started yet (the usual review on the last day), or started today.
        if (!proposal.weekStart.isBefore(today)) return Result.ok(proposal)
        const late = !proposal.weekStart.isBefore(thisWeek)
        const pieces: SetPieceId[] = []
        for (const day of proposal.plan.plannedDays())
            for (const id of proposal.plan.setPiecesOn(day))
                if (!pieces.includes(id)) pieces.push(id)
        const planned = proposal.plan.plannedDays()
        const left = planned.filter(
            (d) => !dayDate(thisWeek, d).isBefore(today)
        )
        const weekStart = left.length > 0 ? thisWeek : thisWeek.addDays(7)
        const used = left.length > 0 ? left : planned
        const days = emptyWeekDays()
        for (const d of used) days[d] = [...pieces]
        const plan = WeekPlan.create({
            id: this.deps.ids.next<'WeekPlan'>('plan'),
            weekStart,
            days,
            status: 'proposed',
            rationale: late ? LATE_REASON : COMEBACK_REASON,
        })
        if (!plan.ok) return Result.err(plan.error)
        return Result.ok({
            ...proposal,
            weekStart,
            plan: plan.value,
            layoutDays: used,
            startsScheduleOn: today,
        })
    }

    private async propose(input: PrepareReviewInput): Outcome<ReviewProposal> {
        const { repos, clock, ids } = this.deps
        const profile = await repos.profile.get()
        if (!profile) return Result.err(AppErrors.notOnboarded())
        const plan = await this.schedule.due(clock.today())
        if (!plan)
            return Result.err(
                new ApplicationError(
                    'review.not_due',
                    'No week is waiting for its review'
                )
            )
        const context = await this.loader.load(plan)
        const layoutDays = await this.layoutDays(profile, context.input)
        const added = await PendingExercises.list(repos.settings)
        const weeksAway = await this.weeksAway(clock.today(), plan.weekStart)
        const composed = new WeeklyReviewComposer(
            progressionPolicyFor(profile.goal)
        ).compose(
            {
                ...context.input,
                ...(layoutDays ? { layoutDays } : {}),
                ...(added.length > 0 ? { added } : {}),
                weeksAway,
                soreAreas: profile.soreAreas,
                equipment: profile.equipment,
            },
            ids
        )
        if (!composed.ok) return Result.err(composed.error)
        const review = composed.value
        const feedback = this.feedback.compose(
            review,
            context.rings,
            context.input.histories
        )
        const base = {
            reviewedPlanId: plan.id,
            weekStart: review.nextWeekStart,
            review,
            rings: context.rings,
            feedback,
            aiReasons: new Map<ExerciseId, string>(),
            ...(layoutDays ? { layoutDays } : {}),
        }
        if (review.restart) {
            const restart = this.restartWeek(
                profile,
                review,
                context,
                await this.archivedLibraryExercises()
            )
            if (!restart.ok) return Result.err(restart.error)
            return Result.ok({
                ...base,
                ...restart.value,
                source: 'rules',
                restart: review.restart,
            })
        }
        const rules = {
            ...base,
            plan: review.proposedPlan,
            newGoals: review.newGoals,
            newExercises: [],
            newTemplates: [],
        }
        if (input.useAi === false)
            return Result.ok({ ...rules, source: 'rules' })
        const client = await this.client()
        if (!client) return Result.ok({ ...rules, source: 'rules' })
        const outcome = await new AiPlanningService(client).plan({
            review,
            profile,
            exercises: context.input.exercises,
            histories: context.input.histories,
            recentAdherence: context.recentAdherence,
            templateFeedback: feedback.sentences,
        })
        return Result.ok({
            ...rules,
            plan: outcome.plan,
            feedback: {
                ...feedback,
                sentences: outcome.feedback as WeeklyFeedback['sentences'],
            },
            aiReasons: outcome.reasons,
            source: outcome.source,
            ...(outcome.source === 'rules'
                ? { aiFallback: outcome.reason.kind }
                : {}),
        })
    }

    /**
     * Whole weeks since the latest of: the last trained day, the day the schedule
     * (re)started, and the first day of the week under review (trial #4, I1), looking
     * back only as far as the long-break threshold. A user who just onboarded and has
     * not trained yet is not "away"; one whose last planned week began weeks ago is.
     */
    private async weeksAway(
        today: LocalDate,
        reviewedWeekStart: LocalDate
    ): Promise<number> {
        const { repos } = this.deps
        const limit = DEFAULT_PROGRESSION_POLICY.longBreakWeeks
        const from = today.addDays(-7 * limit)
        const sessions = await repos.sessions.between(from, today)
        const raw = await repos.settings.get(SettingKeys.scheduleStartedOn)
        const parsed = raw ? LocalDate.parse(raw) : undefined
        const candidates = [
            reviewedWeekStart,
            ...(parsed?.ok ? [parsed.value] : []),
            ...sessions.filter((s) => s.setLogs.length > 0).map((s) => s.date),
        ]
        const anchor = candidates.reduce((a, b) => (b.isAfter(a) ? b : a))
        return Math.min(
            limit,
            Math.max(0, Math.floor(anchor.daysUntil(today) / 7))
        )
    }

    private async client() {
        const { repos, llm } = this.deps
        if (!llm) return undefined
        const provider = await repos.settings.get(SettingKeys.aiProvider)
        if (!provider || !isAiProvider(provider)) return undefined
        const model = await repos.settings.get(SettingKeys.aiModel)
        return llm.create(provider, model)
    }

    /**
     * Trial #3, N4: a partial first week (onboarding mid-week) or a week planned on days
     * the user no longer has must not become the permanent schedule, so next week is
     * laid out on the steady training days of the available days.
     */
    private async layoutDays(
        profile: UserProfile,
        input: ReviewInput
    ): Promise<readonly Weekday[] | undefined> {
        const { plan } = input
        const available = new Set(profile.availableDays)
        const outside = plan.plannedDays().some((d) => !available.has(d))
        const raw = await this.deps.repos.settings.get(
            SettingKeys.scheduleStartedOn
        )
        const parsed = raw ? LocalDate.parse(raw) : undefined
        const onboarded = parsed?.ok ? parsed.value : undefined
        // The schedule started after this week's first day: a partial week.
        const partialFirstWeek =
            onboarded !== undefined &&
            onboarded.isAfter(plan.weekStart) &&
            !onboarded.isAfter(plan.weekEnd)
        if (!outside && !partialFirstWeek) return undefined
        // A week cut short by a late review follows a full week the user already
        // trained on: its days are the user's schedule (perhaps one they shortened with
        // the review's suggestion), so they come back rather than the default spacing
        // (trial #4, D1).
        const previous = input.previousPlan
            ?.plannedDays()
            .filter((d) => available.has(d))
        if (!outside && previous && previous.length > 0) return previous
        return new FirstWeekPlanner(new ExerciseLibrary()).trainingDays(
            profile.availableDays
        )
    }

    /**
     * Library exercises the user archived (stored, but not in the active list). A restart
     * week must not bring them back (trial #4, E3): the user put them away, and as a
     * "new" exercise their first goal would clash with the history they already have.
     */
    private async archivedLibraryExercises(): Promise<Set<ExerciseId>> {
        const { exercises } = this.deps.repos
        const active = new Set((await exercises.list()).map((e) => e.id))
        const out = new Set<ExerciseId>()
        for (const entry of new ExerciseLibrary().all()) {
            const id = libraryExerciseId(entry.key)
            if (!active.has(id) && (await exercises.get(id))) out.add(id)
        }
        return out
    }

    /**
     * A gentle week from the library without the exercises that hurt. Exercises the user
     * already has keep their identity and history: their goal gets a new version at the
     * beginner dose instead of a second first version (invariant 4).
     */
    private restartWeek(
        profile: UserProfile,
        review: WeeklyReview,
        context: ReviewContext,
        archived: ReadonlySet<ExerciseId>
    ): Result<
        Pick<
            ReviewProposal,
            'plan' | 'newGoals' | 'newExercises' | 'newTemplates'
        >,
        DomainError
    > {
        const { ids } = this.deps
        const excluded = new Set(review.restart?.excluded ?? [])
        const library = new ExerciseLibrary(
            new ExerciseLibrary().all().filter((e) => {
                const id = libraryExerciseId(e.key)
                return !excluded.has(id) && !archived.has(id)
            })
        )
        const week = new FirstWeekPlanner(library).plan(
            profile,
            review.nextWeekStart,
            ids
        )
        if (!week.ok)
            // Nothing safe is left: the empty week stands, with the advice to see a
            // professional that the review's reason already carries.
            return Result.ok({
                plan: review.proposedPlan,
                newGoals: [],
                newExercises: [],
                newTemplates: [],
            })
        const reason = review.restart?.reason ?? '다시 가볍게 시작해요.'
        const newGoals: SetPiece[] = []
        const newExercises: Exercise[] = []
        const newTemplates: MotionTemplate[] = []
        const pieceFor = new Map<SetPieceId, SetPieceId>()
        for (const piece of week.value.setPieces) {
            const known = context.exerciseById.get(piece.exerciseId)
            const history = context.input.histories.get(piece.exerciseId)
            const base = history?.latest()
            if (!known || !history || !base) {
                const made = week.value.exercises.find(
                    (e) => e.id === piece.exerciseId
                )
                if (made && !known) newExercises.push(made)
                newTemplates.push(
                    ...week.value.templates.filter(
                        (t) => t.exerciseId === piece.exerciseId && !known
                    )
                )
                newGoals.push(piece)
                pieceFor.set(piece.id, piece.id)
                continue
            }
            const revised = restartGoal(
                history,
                base,
                piece,
                known,
                review.nextWeekStart,
                reason,
                ids
            )
            if (!revised.ok) return Result.err(revised.error)
            newGoals.push(revised.value)
            pieceFor.set(piece.id, revised.value.id)
        }
        const days = emptyWeekDays()
        for (const day of WEEKDAYS)
            days[day] = week.value.plan.setPiecesOn(day).flatMap((id) => {
                const mapped = pieceFor.get(id)
                return mapped ? [mapped] : []
            })
        const plan = WeekPlan.create({
            ...week.value.plan.toProps(),
            weekStart: review.nextWeekStart,
            days,
            rationale: reason,
        })
        if (!plan.ok) return Result.err(plan.error)
        return Result.ok({
            plan: plan.value,
            newGoals,
            newExercises,
            newTemplates,
        })
    }
}

function restartGoal(
    history: GoalHistory,
    base: SetPiece,
    beginner: SetPiece,
    exercise: Exercise,
    validFrom: LocalDate,
    reason: string,
    ids: IdGenerator
) {
    const target =
        beginner.target.type === 'reps' && !exercise.isMotionCapable()
            ? {
                  type: 'time' as const,
                  seconds: Math.max(10, beginner.target.reps * 3),
              }
            : beginner.target
    return history.revise(
        base,
        ids.next<'SetPiece'>('sp'),
        { sets: beginner.sets, target, restSec: beginner.restSec },
        {
            validFrom: base.validFrom.isAfter(validFrom)
                ? base.validFrom
                : validFrom,
            source: 'rule',
            reason,
        },
        exercise
    )
}
