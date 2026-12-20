import {
    ExerciseTrendBuilder,
    MonthCalendarBuilder,
    MuscleBalance,
    PersonalRecords,
    RingCalculator,
    WeeklyFeedbackComposer,
    WeeklyReviewComposer,
    planOn,
    type CalendarMonth,
    type DayRings,
    type ExerciseRecords,
    type ExerciseTrend,
    type MuscleShare,
    type NewRecord,
    type Rings,
    type WeeklyFeedback,
} from '@yo/coach'
import {
    Result,
    asId,
    type Clock,
    type Exercise,
    type ExerciseId,
    type GoalHistory,
    type Id,
    type IdGenerator,
    type LocalDate,
    type Session,
    type SetPiece,
    type SetPieceId,
    type WeekPlan,
} from '@yo/domain'
import type { Repositories } from '../ports/repositories'
import { AppErrors } from '../shared/errors'
import type { Outcome, UseCase } from '../shared/use-case'
import { ReviewContextLoader } from '../review/review-context'
import { PainPauses } from '../shared/pain-pauses'
import { RetiredExercises, eitherOf } from '../shared/retired-exercises'

type Reads = Pick<
    Repositories,
    'plans' | 'exercises' | 'setPieces' | 'sessions' | 'profile' | 'settings'
>

/** Goal versions by id, from every exercise's history (archived ones included). */
async function goalIndex(
    repos: Reads,
    exercises: readonly Exercise[]
): Promise<{
    goals: Map<SetPieceId, SetPiece>
    histories: Map<ExerciseId, GoalHistory>
}> {
    const goals = new Map<SetPieceId, SetPiece>()
    const histories = new Map<ExerciseId, GoalHistory>()
    for (const exercise of exercises) {
        const history = await repos.setPieces.historyFor(exercise.id)
        histories.set(exercise.id, history)
        for (const v of history.all()) goals.set(v.id, v)
    }
    return { goals, histories }
}

/**
 * Active exercises plus archived ones the sessions logged, so an archived exercise's
 * past sets keep their goals in reports and the calendar.
 */
async function exercisesTouching(
    repos: Reads,
    sessions: readonly Session[]
): Promise<Exercise[]> {
    const map = new Map((await repos.exercises.list()).map((e) => [e.id, e]))
    for (const id of new Set(
        sessions.flatMap((s) => s.setLogs.map((l) => l.exerciseId))
    )) {
        if (map.has(id)) continue
        const archived = await repos.exercises.get(id)
        if (archived) map.set(id, archived)
    }
    return [...map.values()]
}

export interface WeekReport {
    readonly weekStart: LocalDate
    readonly plan?: WeekPlan
    /** The week's three rings; absent when no plan covered the week. */
    readonly rings?: Rings
    readonly days: readonly DayRings[]
    readonly muscleBalance: readonly MuscleShare[]
    readonly newRecords: readonly NewRecord[]
    /** Three sentences + one line per exercise (rule-engine template feedback). */
    readonly feedback?: WeeklyFeedback
}

/**
 * The weekly report (spec "리포트"): three rings, a ring per day (a star for unplanned
 * days), muscle balance, new personal records and the template feedback.
 */
export class GetWeekReport implements UseCase<
    { readonly weekStart?: LocalDate },
    WeekReport
> {
    constructor(
        private readonly deps: { readonly repos: Reads; readonly clock: Clock }
    ) {}

    async execute(
        input: { readonly weekStart?: LocalDate } = {}
    ): Outcome<WeekReport> {
        const { repos, clock } = this.deps
        const profile = await repos.profile.get()
        if (!profile) return Result.err(AppErrors.notOnboarded())
        const today = clock.today()
        const current = planOn(await repos.plans.between(today, today), today)
        const weekStart =
            input.weekStart ??
            current?.weekStart ??
            today.startOfWeek(profile.weekStartsOn)
        const weekEnd = weekStart.addDays(6)
        const plan = planOn(
            await repos.plans.between(weekStart, weekStart),
            weekStart
        )
        const sessions = await repos.sessions.between(
            weekStart.addDays(-7 * 52),
            weekEnd
        )
        const exercises = await exercisesTouching(repos, sessions)
        const { goals, histories } = await goalIndex(repos, exercises)
        const active = new Set((await repos.exercises.list()).map((e) => e.id))
        const covering = plan?.weekStart.equals(weekStart) ? plan : undefined
        const ring = new RingCalculator(
            (id) => goals.get(id),
            eitherOf(
                await RetiredExercises.predicate(repos.settings, active),
                PainPauses.predicate(covering ? [covering] : [], sessions)
            )
        )
        const byId = new Map(exercises.map((e) => [e.id, e]))
        const days = Array.from({ length: 7 }, (_, i) =>
            ring.day(weekStart.addDays(i), covering, sessions)
        )
        const feedback = covering
            ? await this.feedback(covering, histories, ring, sessions)
            : undefined
        return Result.ok({
            weekStart,
            ...(covering ? { plan: covering } : {}),
            ...(covering ? { rings: ring.week(covering, sessions) } : {}),
            days,
            muscleBalance: new MuscleBalance().week(weekStart, sessions, (id) =>
                byId.get(id)
            ),
            newRecords: new PersonalRecords(profile.weekStartsOn).newIn(
                weekStart,
                sessions
            ),
            ...(feedback ? { feedback } : {}),
        })
    }

    private async feedback(
        plan: WeekPlan,
        histories: ReadonlyMap<ExerciseId, GoalHistory>,
        ring: RingCalculator,
        sessions: readonly Session[]
    ): Promise<WeeklyFeedback | undefined> {
        // The review is composed only to describe the week; its proposal is discarded.
        const context = await new ReviewContextLoader(this.deps.repos).load(
            plan
        )
        const review = new WeeklyReviewComposer().compose(
            context.input,
            new ScratchIds()
        )
        if (!review.ok) return undefined
        return new WeeklyFeedbackComposer().compose(
            review.value,
            ring.week(plan, sessions),
            histories
        )
    }
}

/** Month grid with a mini ring per day and each week row's rings (spec "캘린더"). */
export class GetMonthCalendar implements UseCase<
    { readonly anyDay?: LocalDate },
    CalendarMonth
> {
    constructor(
        private readonly deps: { readonly repos: Reads; readonly clock: Clock }
    ) {}

    async execute(
        input: { readonly anyDay?: LocalDate } = {}
    ): Outcome<CalendarMonth> {
        const { repos, clock } = this.deps
        const profile = await repos.profile.get()
        if (!profile) return Result.err(AppErrors.notOnboarded())
        const day = input.anyDay ?? clock.today()
        // A grid week can start 6 days before the month; its pauses read the week before.
        const first = day.startOfMonth().addDays(-14)
        const last = day.startOfMonth().addDays(day.daysInMonth() + 7)
        const plans = await repos.plans.between(first, last)
        const sessions = await repos.sessions.between(first, last)
        const active = new Set((await repos.exercises.list()).map((e) => e.id))
        const { goals, histories } = await goalIndex(
            repos,
            await exercisesTouching(repos, sessions)
        )
        return Result.ok(
            new MonthCalendarBuilder(
                (id) => goals.get(id),
                eitherOf(
                    await RetiredExercises.predicate(repos.settings, active),
                    PainPauses.predicate(plans, sessions)
                )
            ).build(
                day,
                profile.weekStartsOn,
                plans,
                sessions,
                histories.values()
            )
        )
    }
}

/** "날짜를 누르면 그날의 운동, 세트별 기록, RPE, 통증 기록이 나옵니다". */
export class GetDayDetail implements UseCase<
    { readonly date: LocalDate },
    readonly Session[]
> {
    constructor(
        private readonly deps: {
            readonly repos: Pick<Repositories, 'sessions'>
        }
    ) {}

    async execute(input: {
        readonly date: LocalDate
    }): Outcome<readonly Session[]> {
        return Result.ok(
            await this.deps.repos.sessions.between(input.date, input.date)
        )
    }
}

/** Ids for a throwaway review: a prefix no stored id uses, so nothing can collide. */
class ScratchIds implements IdGenerator {
    private n = 0
    next<Brand extends string>(prefix: string): Id<Brand> {
        this.n += 1
        return asId<Brand>(`report.${prefix}.${this.n}`)
    }
}

export interface ExerciseProgress {
    readonly exercise: Exercise
    readonly trend: ExerciseTrend
    readonly records?: ExerciseRecords
}

/** Per-exercise weekly volume with a Theil–Sen trend line, goal-change markers and records. */
export class GetExerciseProgress implements UseCase<
    { readonly weeks?: number },
    readonly ExerciseProgress[]
> {
    constructor(
        private readonly deps: { readonly repos: Reads; readonly clock: Clock }
    ) {}

    async execute(
        input: { readonly weeks?: number } = {}
    ): Outcome<readonly ExerciseProgress[]> {
        const { repos, clock } = this.deps
        const profile = await repos.profile.get()
        if (!profile) return Result.err(AppErrors.notOnboarded())
        const weeks = Math.max(1, Math.min(52, input.weeks ?? 6))
        const lastWeek = clock.today().startOfWeek(profile.weekStartsOn)
        const sessions = await repos.sessions.between(
            lastWeek.addDays(-7 * 520),
            lastWeek.addDays(6)
        )
        const records = new PersonalRecords(profile.weekStartsOn).compute(
            sessions
        )
        const builder = new ExerciseTrendBuilder()
        const out: ExerciseProgress[] = []
        for (const exercise of await repos.exercises.list()) {
            const history = await repos.setPieces.historyFor(exercise.id)
            const record = records.get(exercise.id)
            out.push({
                exercise,
                trend: builder.build(
                    exercise.id,
                    lastWeek,
                    weeks,
                    sessions,
                    history
                ),
                ...(record ? { records: record } : {}),
            })
        }
        return Result.ok(out)
    }
}
