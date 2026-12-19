import {
    DEFAULT_PROGRESSION_POLICY,
    RingCalculator,
    WeeklyReviewComposer,
    planOn,
    type ReviewInput,
    type Rings,
} from '@yo/coach'
import type {
    Exercise,
    ExerciseId,
    GoalHistory,
    LocalDate,
    Session,
    SetPiece,
    SetPieceId,
    WeekPlan,
} from '@yo/domain'
import type { Repositories } from '../ports/repositories'
import { PainPauses } from '../shared/pain-pauses'
import { RetiredExercises, eitherOf } from '../shared/retired-exercises'

/** Weeks of history read for trends and plateau detection. */
const TREND_WEEKS = DEFAULT_PROGRESSION_POLICY.trendWeeks

/** Everything the review of one week reads, loaded once. */
export interface ReviewContext {
    readonly input: ReviewInput
    /** Every exercise known, archived ones included (variants, paused exercises). */
    readonly exerciseById: ReadonlyMap<ExerciseId, Exercise>
    readonly rings: Rings
    /** Adherence of the (up to three) weeks before the reviewed one, oldest first. */
    readonly recentAdherence: readonly number[]
}

type Reads = Pick<
    Repositories,
    'plans' | 'exercises' | 'setPieces' | 'sessions' | 'settings'
>

/**
 * Loads the review input of a plan week: the week before (for "two weeks running" and
 * exercises paused for pain), every exercise and goal history that any of them touch,
 * and the sessions of the trend window.
 */
export class ReviewContextLoader {
    constructor(private readonly repos: Reads) {}

    async load(plan: WeekPlan): Promise<ReviewContext> {
        const { repos } = this
        const trendStart = plan.weekStart.addDays(-7 * (TREND_WEEKS - 1))
        const sessions = await repos.sessions.between(trendStart, plan.weekEnd)
        const earlier = await repos.plans.between(
            trendStart,
            plan.weekStart.addDays(-1)
        )
        const previousPlan = this.weekPlan(earlier, plan.weekStart.addDays(-7))

        const exerciseById = new Map(
            (await repos.exercises.list()).map((e) => [e.id, e])
        )
        const active = new Set(exerciseById.keys())
        const pieceIds = new Set<SetPieceId>([
            ...plan.allSetPieceIds(),
            ...(previousPlan?.allSetPieceIds() ?? []),
        ])
        const referenced = new Set<ExerciseId>()
        for (const id of pieceIds) {
            const piece = await repos.setPieces.get(id)
            if (piece) referenced.add(piece.exerciseId)
        }
        for (const id of referenced) {
            if (exerciseById.has(id)) continue
            const archived = await repos.exercises.get(id)
            if (archived) exerciseById.set(id, archived)
        }
        const histories = new Map<ExerciseId, GoalHistory>()
        for (const id of exerciseById.keys())
            histories.set(id, await repos.setPieces.historyFor(id))

        const goals = new Map<SetPieceId, SetPiece>()
        for (const history of histories.values())
            for (const v of history.all()) goals.set(v.id, v)
        const rings = new RingCalculator(
            (id) => goals.get(id),
            eitherOf(
                await RetiredExercises.predicate(repos.settings, active),
                PainPauses.predicate([plan], sessions)
            )
        ).week(plan, sessions)
        return {
            input: {
                plan,
                ...(previousPlan ? { previousPlan } : {}),
                exercises: [...exerciseById.values()],
                histories,
                sessions,
                archived: new Set(
                    [...exerciseById.keys()].filter((id) => !active.has(id))
                ),
            },
            exerciseById,
            rings,
            recentAdherence: this.recentAdherence(plan, earlier, sessions),
        }
    }

    private weekPlan(
        plans: readonly WeekPlan[],
        weekStart: LocalDate
    ): WeekPlan | undefined {
        const plan = planOn(plans, weekStart)
        return plan && plan.weekStart.equals(weekStart) ? plan : undefined
    }

    private recentAdherence(
        plan: WeekPlan,
        earlier: readonly WeekPlan[],
        sessions: readonly Session[]
    ): number[] {
        const composer = new WeeklyReviewComposer()
        const out: number[] = []
        for (let back = 3; back >= 1; back--) {
            const week = this.weekPlan(
                earlier,
                plan.weekStart.addDays(-7 * back)
            )
            if (week) out.push(composer.adherence(week, sessions).ratio)
        }
        return out
    }
}
