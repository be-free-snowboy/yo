import {
    RingCalculator,
    type CountingMode,
    type DayRings,
    type Rings,
} from '@yo/coach'
import {
    Result,
    SetLogs,
    type Clock,
    type ExerciseId,
    type LocalDate,
    type SessionId,
    type Target,
    type WeekPlan,
    type Weekday,
} from '@yo/domain'
import type { Repositories } from '../ports/repositories'
import { AppErrors } from '../shared/errors'
import { PainPauses } from '../shared/pain-pauses'
import { RetiredExercises, eitherOf } from '../shared/retired-exercises'
import { SessionProgramComposer } from '../shared/session-program'
import type { Outcome, UseCase } from '../shared/use-case'
import { WeeklyReviewSchedule } from '../review/weekly-review-schedule'
import { readWorkoutSchedule, type WorkoutSchedule } from './workout-schedule'

export interface TodayItem {
    readonly exerciseId: ExerciseId
    readonly name: string
    readonly icon: string
    readonly sets: number
    readonly target: Target
    readonly restSec: number
    readonly mode: CountingMode
    /** The starter template needs the 5-rep trial before the camera counts. */
    readonly needsTrial: boolean
}

export interface TodayOverview {
    readonly date: LocalDate
    readonly planId?: WeekPlan['id']
    readonly items: readonly TodayItem[]
    /** Confirmed dates to show when there is no workout to start today. */
    readonly schedule?: WorkoutSchedule
    readonly estimatedSeconds: number
    readonly weekRings?: Rings
    readonly dayRings: DayRings
    readonly trainedToday: boolean
    /** Ask the three readiness taps before starting (nothing trained yet today). */
    readonly askReadiness: boolean
    /** The 5-minute version is always one tap away when there is something to train. */
    readonly minimumSession: {
        readonly available: boolean
        readonly estimatedSeconds: number
    }
    /** Sessions whose next-morning pain answer is due. */
    readonly morningPainDue: readonly SessionId[]
    /**
     * Today's finished workout whose summary (힘든 정도, pain right after) was never
     * answered — it ended while the app was closed, or the summary was left (trial #5,
     * P12). The newest one; the screen offers to open its summary.
     */
    readonly summaryDue?: {
        readonly sessionId: SessionId
        readonly completedSets: number
        readonly metSets: number
    }
    /** The week's review can be done (last day of the plan week or later). */
    readonly reviewDue: boolean
    /**
     * Nothing is planned today, but a planned day earlier this week was missed: its
     * workout can be done today instead (spec 링 "계획이 없던 날의 추가 운동"; an extra
     * day makes up for a missed one in the rings and the review). The latest missed day.
     * Start it with `planDay` (final trial, F4).
     */
    readonly makeUp?: {
        readonly day: Weekday
        readonly estimatedSeconds: number
    }
    /** A workout was interrupted (app killed): offer to resume it. */
    readonly unfinishedSessionId?: SessionId
    /**
     * Planned today but held back: the pain light was red for them this week (P3). The
     * screen says so ("통증 때문에 이번 주는 쉬어요") instead of leaving them out silently.
     */
    readonly painPaused: readonly {
        readonly exerciseId: ExerciseId
        readonly name: string
    }[]
}

export interface TodayInput {
    readonly cameraAvailable: boolean
}

/**
 * The 오늘 screen: today's planned exercises, this week's rings, whether to ask the
 * readiness question and offer the minimum session, pending pain questions, the review
 * and an interrupted workout.
 */
export class GetTodayOverview implements UseCase<TodayInput, TodayOverview> {
    private readonly composer: SessionProgramComposer
    private readonly reviews: WeeklyReviewSchedule

    constructor(
        private readonly deps: {
            readonly repos: Pick<
                Repositories,
                | 'plans'
                | 'setPieces'
                | 'exercises'
                | 'templates'
                | 'sessions'
                | 'profile'
                | 'settings'
            >
            readonly clock: Clock
        }
    ) {
        this.composer = new SessionProgramComposer(deps.repos)
        this.reviews = new WeeklyReviewSchedule(deps.repos.plans)
    }

    async execute(input: TodayInput): Outcome<TodayOverview> {
        const { repos, clock } = this.deps
        const profile = await repos.profile.get()
        if (!profile) return Result.err(AppErrors.notOnboarded())
        const today = clock.today()
        const program = await this.composer.compose(today, {
            cameraAvailable: input.cameraAvailable,
        })
        const minimal = await this.composer.compose(today, {
            cameraAvailable: input.cameraAvailable,
            minimal: true,
        })
        const plan = program.plan
        const weekStart =
            plan?.weekStart ?? today.startOfWeek(profile.weekStartsOn)
        // The week before too: the morning questions and late red lights (PainPauses).
        const sessions = await repos.sessions.between(
            weekStart.addDays(-7),
            weekStart.addDays(6)
        )
        const goals = new Map(
            (
                await Promise.all(
                    (plan?.allSetPieceIds() ?? []).map((id) =>
                        repos.setPieces.get(id)
                    )
                )
            ).flatMap((p) => (p ? [[p.id, p] as const] : []))
        )
        const active = new Set((await repos.exercises.list()).map((e) => e.id))
        const rings = new RingCalculator(
            (id) => goals.get(id),
            eitherOf(
                await RetiredExercises.predicate(repos.settings, active),
                PainPauses.predicate(plan ? [plan] : [], sessions)
            )
        )
        const todays = sessions.filter((s) => s.date.equals(today))
        const trainedToday = todays.some((s) => s.setLogs.length > 0)
        const unfinished = await repos.sessions.unfinished()
        const unanswered = todays
            .filter(
                (s) => s.isFinished && s.painAfter === undefined && s.hasWork()
            )
            .toSorted((a, b) => b.startedAt - a.startedAt)[0]
        const makeUp =
            plan &&
            !trainedToday &&
            plan.setPiecesOn(today.weekday()).length === 0
                ? await this.makeUp(plan, today, sessions, input)
                : undefined
        const painPaused = []
        for (const id of program.painPaused) {
            const exercise = await repos.exercises.get(id)
            painPaused.push({ exerciseId: id, name: exercise?.name ?? id })
        }
        const schedule = !program.items.length
            ? await readWorkoutSchedule(repos.plans, today)
            : undefined
        return Result.ok({
            date: today,
            ...(plan ? { planId: plan.id } : {}),
            ...(schedule ? { schedule } : {}),
            items: program.items.map((item) => ({
                exerciseId: item.exercise.id,
                name: item.exercise.name,
                icon: item.exercise.icon,
                sets: item.dose.sets,
                target: item.dose.target,
                restSec: item.dose.restSec,
                mode: item.mode,
                needsTrial: program.trialRequired.includes(item.exercise.id),
            })),
            estimatedSeconds: program.estimatedSeconds,
            ...(plan ? { weekRings: rings.week(plan, sessions) } : {}),
            dayRings: rings.day(today, plan, sessions),
            trainedToday,
            askReadiness: program.items.length > 0 && !trainedToday,
            minimumSession: {
                available: minimal.items.length > 0,
                estimatedSeconds: minimal.estimatedSeconds,
            },
            morningPainDue: sessions
                .filter(
                    (s) =>
                        s.isFinished &&
                        s.painNextMorning === undefined &&
                        s.hasWork() &&
                        s.date.isBefore(today) &&
                        !s.date.isBefore(today.addDays(-2))
                )
                .map((s) => s.id),
            ...(unanswered
                ? {
                      summaryDue: {
                          sessionId: unanswered.id,
                          completedSets: unanswered.setLogs.length,
                          metSets: unanswered.setLogs.filter(SetLogs.met)
                              .length,
                      },
                  }
                : {}),
            reviewDue: await this.reviews.isDue(today),
            ...(makeUp ? { makeUp } : {}),
            ...(unfinished ? { unfinishedSessionId: unfinished.id } : {}),
            painPaused,
        })
    }

    /**
     * The latest planned day of this week before today with no training, unless an
     * extra day this week already made up for every missed one (as the rings count).
     */
    private async makeUp(
        plan: WeekPlan,
        today: LocalDate,
        sessions: readonly { readonly date: LocalDate; hasWork(): boolean }[],
        input: TodayInput
    ): Promise<TodayOverview['makeUp']> {
        const trained = new Set(
            sessions
                .filter(
                    (s) =>
                        s.hasWork() &&
                        plan.contains(s.date) &&
                        s.date.isBefore(today)
                )
                .map((s) => s.date.toString())
        )
        const planned = plan.plannedDates().filter((d) => d.isBefore(today))
        const missedDays = planned.filter((d) => !trained.has(d.toString()))
        const plannedSet = new Set(planned.map((d) => d.toString()))
        const extras = [...trained].filter((d) => !plannedSet.has(d)).length
        const missed =
            missedDays.length > extras ? missedDays.at(-1) : undefined
        if (!missed) return undefined
        const program = await this.composer.compose(today, {
            cameraAvailable: input.cameraAvailable,
            planDay: missed.weekday(),
        })
        return program.items.length > 0
            ? {
                  day: missed.weekday(),
                  estimatedSeconds: program.estimatedSeconds,
              }
            : undefined
    }
}
