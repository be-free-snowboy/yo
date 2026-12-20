import { describe, expect, it } from 'vitest'
import {
    GoalHistory,
    LocalDate,
    SequentialIdGenerator,
    SetPiece,
    asId,
    type Exercise,
    type GoalSource,
} from '@yo/domain'
import {
    DEFAULT_PROGRESSION_POLICY,
    progressionPolicyFor,
    GoalTrend,
    PlateauDetector,
    RuleChain,
    WeekMetrics,
    WeeklyReviewComposer,
    median,
    theilSen,
    type ExerciseWeek,
    type RuleContext,
} from '../index'
import { exercise, motion } from './fixtures'
import {
    histories,
    session,
    weekPlan,
    type DayLog,
} from './progression-fixtures'

const day = LocalDate.of
const policy = DEFAULT_PROGRESSION_POLICY
const W1 = '2026-12-07'

function reps(
    ex: Exercise & { motionTemplateId?: unknown },
    id: string,
    amount: number,
    sets = 3,
    from = W1,
    source: GoalSource = 'rule'
): SetPiece {
    return SetPiece.forReps(asId(id), motion(ex.libraryKey as string), amount, {
        sets,
        restSec: 45,
        validFrom: day(from),
        source,
    }).unwrap()
}

/** A rule context for one exercise week with the given per-set achievements. */
function ctx(input: {
    ex?: Exercise
    goal: SetPiece
    sets: readonly number[]
    rpe?: number
    light?: 'green' | 'yellow' | 'red'
    plannedSets?: number
    history?: readonly SetPiece[]
    previous?: { goal: SetPiece; sets: readonly number[] }
    adherence?: number
    previousAdherence?: number
    trainedDays?: number
    variants?: readonly Exercise[]
}): RuleContext {
    const ex = input.ex ?? motion('step-up')
    const mk = (
        goal: SetPiece,
        sets: readonly number[],
        weekStart: string
    ): ExerciseWeek => {
        const s = session(
            {
                date: weekStart,
                sets: { x: sets },
                ...(input.rpe !== undefined ? { rpe: input.rpe } : {}),
            },
            new Map([['x', goal]])
        )
        return {
            weekStart: day(weekStart),
            exercise: ex,
            goal,
            plannedDays: 1,
            plannedSets: input.plannedSets ?? goal.sets,
            logs: s.setLogs,
            adjustedLogs: [],
            trainedDays: sets.length > 0 ? (input.trainedDays ?? 1) : 0,
            ...(input.rpe !== undefined ? { rpe: input.rpe } : {}),
            ...(input.light ? { light: input.light } : {}),
        }
    }
    const week = mk(input.goal, input.sets, input.goal.validFrom.toString())
    const previous = input.previous
        ? mk(
              input.previous.goal,
              input.previous.sets,
              input.goal.validFrom.addDays(-7).toString()
          )
        : undefined
    const history = new GoalHistory(
        input.goal.exerciseId,
        input.history ?? [input.goal]
    )
    return {
        week,
        previous,
        metrics: WeekMetrics.of(week, policy.assumedRpe),
        previousMetrics: previous
            ? WeekMetrics.of(previous, policy.assumedRpe)
            : undefined,
        trend: new GoalTrend(history),
        adherence: input.adherence ?? 1,
        ...(input.previousAdherence !== undefined
            ? { previousAdherence: input.previousAdherence }
            : {}),
        policy,
        exerciseById: (id) => (input.variants ?? []).find((v) => v.id === id),
    }
}

const chain = new RuleChain()
const step = () => motion('step-up')

describe('WeekMetrics', () => {
    it('measures completion against the plan, extra sets never above 100 %', () => {
        const goal = reps(exercise('squat'), 'g', 10, 3)
        const m = ctx({
            ex: motion('squat'),
            goal,
            sets: [10, 10, 5],
            plannedSets: 3,
        }).metrics
        expect(m.completion).toBeCloseTo((1 + 1 + 0.5) / 3)
        expect(m.allMet).toBe(false)
        expect(m.minSurplus).toBe(-5)
        const extra = ctx({
            ex: motion('squat'),
            goal,
            sets: [10, 10, 10, 10],
            plannedSets: 3,
        }).metrics
        expect(extra.completion).toBe(1)
        const missing = ctx({
            ex: motion('squat'),
            goal,
            sets: [12, 12],
            plannedSets: 3,
        }).metrics
        expect(missing.allMet).toBe(false)
        expect(missing.completion).toBeCloseTo(2 / 3)
        expect(missing.rpeKnown).toBe(false)
        expect(missing.rpe).toBe(policy.assumedRpe)
    })
})

describe('rule chain (spec weekly rule table)', () => {
    it('increases reps by +1/+2 when every set had room to spare and RPE ≤ 8', () => {
        const goal = reps(exercise('step-up'), 'g', 10)
        expect(
            chain.decide(ctx({ goal, sets: [11, 11, 12], rpe: 7 }))
        ).toMatchObject({
            ruleId: 'increase',
            action: 'increase',
            change: { target: { reps: 11 } },
            reason: '3세트 모두 여유 있게 달성했어요.',
        })
        expect(
            chain.decide(
                ctx({
                    ex: motion('squat'),
                    goal: reps(exercise('squat'), 'q', 10),
                    sets: [12, 12, 12],
                    rpe: 5,
                })
            ).change?.target
        ).toEqual({ type: 'reps', reps: 12 })
        // Exactly on target: one more week to prove it (repetition principle).
        expect(
            chain.decide(ctx({ goal, sets: [10, 10, 10], rpe: 6 }))
        ).toMatchObject({ ruleId: 'default-hold', action: 'hold' })
    })

    it('caps aerobic growth at 10 % a week', () => {
        const goal = reps(exercise('step-up'), 'g', 10)
        expect(step().modality).toBe('aerobic')
        const d = chain.decide(ctx({ goal, sets: [13, 13, 13], rpe: 5 }))
        expect(d.change?.target).toEqual({ type: 'reps', reps: 11 })
    })

    it('grows timed goals 5–10 %, rounded to 5 s, only with a known easy RPE', () => {
        const plank = exercise('plank')
        const goal = SetPiece.forTime(asId('t'), plank, 40, {
            sets: 3,
            restSec: 30,
            validFrom: day(W1),
            source: 'rule',
        }).unwrap()
        const easy = chain.decide(
            ctx({ ex: plank, goal, sets: [40, 40, 40], rpe: 5 })
        )
        expect(easy.change?.target).toEqual({ type: 'time', seconds: 44 }) // +10 % is the ceiling (M6)
        const ok = chain.decide(
            ctx({ ex: plank, goal, sets: [40, 40, 40], rpe: 8 })
        )
        expect(ok.change?.target).toEqual({ type: 'time', seconds: 42 }) // +5 %: rounding down to 5 s would undo it
        expect(
            chain.decide(ctx({ ex: plank, goal, sets: [40, 40, 40] }))
        ).toMatchObject({ action: 'hold' })
    })

    it('adds a set at the rep cap, then switches to the harder variant at the floor', () => {
        const limits = step().progression
        const atCap = reps(exercise('step-up'), 'g', limits.repCap, 2)
        expect(
            chain.decide(
                ctx({
                    goal: atCap,
                    sets: [limits.repCap, limits.repCap],
                    rpe: 7,
                })
            )
        ).toMatchObject({ action: 'addSet', change: { sets: 3 } })
        const maxed = reps(
            exercise('step-up'),
            'g2',
            limits.repCap,
            limits.maxSets
        )
        const full = Array.from({ length: limits.maxSets }, () => limits.repCap)
        expect(
            chain.decide(ctx({ goal: maxed, sets: full, rpe: 7 }))
        ).toMatchObject({ ruleId: 'rep-cap', action: 'hold' })
        const squat = motion('squat')
        const sitToStand = motion('sit-to-stand')
        const capGoal = reps(
            exercise('sit-to-stand'),
            'g3',
            sitToStand.progression.repCap,
            sitToStand.progression.maxSets
        )
        const switched = chain.decide(
            ctx({
                ex: sitToStand,
                goal: capGoal,
                sets: Array.from(
                    { length: sitToStand.progression.maxSets },
                    () => sitToStand.progression.repCap
                ),
                rpe: 6,
                variants: [squat],
            })
        )
        expect(switched).toMatchObject({
            action: 'switchHarder',
            switchTo: squat.id,
            change: {
                target: { type: 'reps', reps: squat.progression.repFloor },
            },
        })
    })

    it('holds at 80–99 %, at RPE 9 and on a yellow light', () => {
        const goal = reps(exercise('step-up'), 'g', 10)
        expect(
            chain.decide(ctx({ goal, sets: [10, 10, 7], rpe: 6 }))
        ).toMatchObject({ ruleId: 'hold', reason: '아직 몸이 적응 중이에요.' })
        expect(
            chain.decide(ctx({ goal, sets: [12, 12, 12], rpe: 9 }))
        ).toMatchObject({
            ruleId: 'hold',
            reason: '많이 힘들었던 주라 목표를 그대로 둬요.',
        })
        expect(
            chain.decide(
                ctx({ goal, sets: [12, 12, 12], rpe: 5, light: 'yellow' })
            )
        ).toMatchObject({ ruleId: 'hold' })
    })

    it('cuts 10 % only after two under-80 % weeks on the same goal', () => {
        const goal = reps(exercise('step-up'), 'g', 15)
        expect(
            chain.decide(ctx({ goal, sets: [10, 9, 8], rpe: 8 }))
        ).toMatchObject({ action: 'hold', ruleId: 'default-hold' })
        const twice = chain.decide(
            ctx({
                goal,
                sets: [10, 9, 8],
                rpe: 8,
                previous: { goal, sets: [9, 9, 9] },
            })
        )
        expect(twice).toMatchObject({
            action: 'decrease',
            change: { target: { reps: 14 } },
            reason: '목표가 너무 높았어요.',
        })
        const small = reps(exercise('step-up'), 's', 1)
        expect(
            chain.decide(
                ctx({
                    goal: small,
                    sets: [0, 0, 0],
                    rpe: 8,
                    previous: { goal: small, sets: [0, 0, 0] },
                })
            ).action
        ).toBe('hold')
        const changed = reps(exercise('step-up'), 'c', 12)
        expect(
            chain.decide(
                ctx({
                    goal,
                    sets: [10, 9, 8],
                    previous: { goal: changed, sets: [5, 5, 5] },
                })
            ).action
        ).toBe('hold')
    })

    it('puts safety first: a red light stops progression and drops or eases the exercise', () => {
        const goal = reps(exercise('squat'), 'g', 10)
        const red = chain.decide(
            ctx({
                ex: motion('squat'),
                goal,
                sets: [12, 12, 12],
                rpe: 5,
                light: 'red',
            })
        )
        expect(red).toMatchObject({
            action: 'remove',
            stopped: true,
            reason: '통증이 있어서 다음 주는 쉬어요.',
        })
        const easier = motion('sit-to-stand')
        const eased = chain.decide(
            ctx({
                ex: motion('squat'),
                goal,
                sets: [12, 12, 12],
                light: 'red',
                variants: [easier],
            })
        )
        expect(eased).toMatchObject({
            action: 'switchEasier',
            switchTo: easier.id,
        })
    })

    it('never cuts a skipped week, and gates increases on 60 % adherence', () => {
        const goal = reps(exercise('step-up'), 'g', 10)
        expect(
            chain.decide(ctx({ goal, sets: [], previous: { goal, sets: [] } }))
        ).toMatchObject({ ruleId: 'not-performed', action: 'hold' })
        expect(
            chain.decide(
                ctx({ goal, sets: [12, 12, 12], rpe: 5, adherence: 0.5 })
            )
        ).toMatchObject({ ruleId: 'consistency-gate', action: 'hold' })
    })

    it('takes a recovery week after three weekly increases, then restores the goal', () => {
        const ex = exercise('step-up')
        const v1 = reps(ex, 'v1', 10, 3, '2026-11-16')
        const mk = (
            prev: SetPiece,
            id: string,
            from: string,
            change: { sets?: number; target?: { type: 'reps'; reps: number } }
        ) =>
            prev
                .revise(
                    asId(id),
                    change,
                    { validFrom: day(from), source: 'rule' },
                    step()
                )
                .unwrap()
        const v2 = mk(v1, 'v2', '2026-11-23', {
            target: { type: 'reps', reps: 11 },
        })
        const v3 = mk(v2, 'v3', '2026-11-30', {
            target: { type: 'reps', reps: 12 },
        })
        const v4 = mk(v3, 'v4', W1, { target: { type: 'reps', reps: 13 } })
        const trend = new GoalTrend(
            new GoalHistory(v1.exerciseId, [v1, v2, v3, v4])
        )
        expect(trend.increaseStreak(day(W1))).toBe(3)
        const deload = chain.decide(
            ctx({
                goal: v4,
                sets: [14, 14, 14],
                rpe: 6,
                history: [v1, v2, v3, v4],
            })
        )
        expect(deload).toMatchObject({
            ruleId: 'deload',
            action: 'deload',
            change: { sets: 2 },
            reason: '회복 주간이에요.',
        })
        const v5 = mk(v4, 'v5', '2026-12-14', { sets: 2 })
        const after = chain.decide(
            ctx({
                goal: v5,
                sets: [13, 13],
                rpe: 4,
                history: [v1, v2, v3, v4, v5],
            })
        )
        expect(after).toMatchObject({
            action: 'restore',
            change: { sets: 3, target: { reps: 13 } },
        })
        // A gap week breaks the increase streak.
        const late = mk(v3, 'v4b', '2026-12-21', {
            target: { type: 'reps', reps: 13 },
        })
        expect(
            new GoalTrend(
                new GoalHistory(v1.exerciseId, [v1, v2, v3, late])
            ).increaseStreak(day('2026-12-21'))
        ).toBe(0)
        // Single-set goals deload on the amount.
        const one = reps(ex, 'o1', 10, 1, '2026-11-16')
        const o2 = mk(one, 'o2', '2026-11-23', {
            target: { type: 'reps', reps: 11 },
        })
        const o3 = mk(o2, 'o3', '2026-11-30', {
            target: { type: 'reps', reps: 12 },
        })
        const o4 = mk(o3, 'o4', W1, { target: { type: 'reps', reps: 14 } })
        expect(
            chain.decide(
                ctx({
                    goal: o4,
                    sets: [15],
                    rpe: 6,
                    history: [one, o2, o3, o4],
                })
            ).change?.target
        ).toEqual({ type: 'reps', reps: 9 })
    })
})

describe('trends', () => {
    it('Theil–Sen ignores a single wrong count', () => {
        const clean = theilSen(
            [0, 1, 2, 3, 4, 5].map((x) => ({ x, y: 100 + 10 * x }))
        )
        expect(clean?.slope).toBeCloseTo(10)
        const outlier = theilSen(
            [100, 110, 400, 130, 140, 150].map((y, x) => ({ x, y }))
        )
        expect(outlier?.slope).toBeCloseTo(10)
        expect(outlier?.at(0)).toBeCloseTo(100)
        expect(theilSen([{ x: 1, y: 1 }])).toBeUndefined()
        expect(median([])).toBeNaN()
        expect(median([3, 1, 2, 4])).toBe(2.5)
    })

    it('flags 3+ flat weeks as a plateau; skipped weeks are not a plateau', () => {
        const detector = new PlateauDetector(policy)
        const squat = motion('squat')
        expect(
            detector.detect(squat, [80, 90, 90, 91, 90, 90], true)
        ).toMatchObject({ weeks: 4, suggestion: 'variant' })
        expect(
            detector.detect(squat, [0, 0, 90, 91, 90, 90], false)
        ).toMatchObject({ weeks: 3, suggestion: 'timer' })
        expect(
            detector.detect(squat, [90, 90, 0, 91, 90, 90], true)
        ).toBeUndefined()
        expect(
            detector.detect(squat, [60, 70, 80, 90, 100, 110], true)
        ).toBeUndefined()
        expect(
            detector.detect(
                exercise('plank'),
                [0, 0, 120, 120, 120, 120],
                false
            )?.suggestion
        ).toBe('variant')
    })
})

describe('WeeklyReviewComposer', () => {
    const composer = new WeeklyReviewComposer()

    function setup(
        days: readonly DayLog[],
        opts: {
            previousDays?: readonly DayLog[]
            extraHistory?: readonly SetPiece[]
        } = {}
    ) {
        const stepEx = step()
        const plankEx = exercise('plank')
        const squatEx = motion('squat')
        const stepGoal = reps(exercise('step-up'), 'sp-step', 10, 3)
        const plankGoal = SetPiece.forTime(asId('sp-plank'), plankEx, 40, {
            sets: 2,
            restSec: 30,
            validFrom: day('2026-11-30'),
            source: 'rule',
        }).unwrap()
        const squatGoal = reps(exercise('squat'), 'sp-squat', 10, 2)
        const goals = new Map([
            ['step', stepGoal],
            ['plank', plankGoal],
            ['squat', squatGoal],
        ])
        const plan = weekPlan(
            'plan-w1',
            W1,
            [stepGoal.id, plankGoal.id, squatGoal.id],
            ['mon', 'wed', 'fri']
        )
        const previousPlan = weekPlan(
            'plan-w0',
            '2026-11-30',
            [plankGoal.id],
            ['mon', 'wed', 'fri']
        )
        const sessions = [...days, ...(opts.previousDays ?? [])].map((d) =>
            session(d, goals)
        )
        return {
            input: {
                plan,
                previousPlan,
                exercises: [stepEx, plankEx, squatEx, motion('sit-to-stand')],
                histories: histories(
                    plankGoal,
                    stepGoal,
                    squatGoal,
                    ...(opts.extraHistory ?? [])
                ),
                sessions,
            },
            stepGoal,
            plankGoal,
            squatGoal,
        }
    }

    it('turns a good week into new goal versions and a proposed plan with the same days', () => {
        const days: DayLog[] = ['2026-12-07', '2026-12-09', '2026-12-11'].map(
            (date) => ({
                date,
                sets: { step: [12, 12, 11], plank: [40, 40], squat: [10, 10] },
                rpe: 6,
            })
        )
        const { input, stepGoal, squatGoal } = setup(days)
        const review = composer
            .compose(input, new SequentialIdGenerator())
            .unwrap()
        expect(review.adherence).toMatchObject({
            plannedDays: 3,
            trainedDays: 3,
            ratio: 1,
        })
        expect(review.nextWeekStart.toString()).toBe('2026-12-14')
        const byName = Object.fromEntries(review.diffs.map((d) => [d.name, d]))
        expect(byName['스텝업']).toMatchObject({
            changed: true,
            before: { target: { reps: 10 } },
            after: { target: { reps: 11 } },
        })
        expect(byName['플랭크']).toMatchObject({
            changed: true,
            after: { target: { seconds: 44 } },
        })
        expect(byName['스쿼트']).toMatchObject({
            changed: false,
            decision: { action: 'hold' },
        })
        expect(
            review.newGoals.map((g) => [
                g.revision,
                g.supersedes,
                g.validFrom.toString(),
                g.source,
            ])
        ).toEqual([
            [2, stepGoal.id, '2026-12-14', 'rule'],
            [2, 'sp-plank', '2026-12-14', 'rule'],
        ])
        expect(review.proposedPlan.status).toBe('proposed')
        expect(review.proposedPlan.weekStart.toString()).toBe('2026-12-14')
        const monday = review.proposedPlan.setPiecesOn('mon')
        expect(monday).toContain(squatGoal.id)
        expect(monday).toContain(review.newGoals[0]?.id)
        expect(review.proposedPlan.plannedDays()).toEqual(['mon', 'wed', 'fri'])
        expect(review.scheduleSuggestion).toBeUndefined()
    })

    it('removes a red-light exercise, suggests fewer days when adherence is low, and respects user edits', () => {
        const days: DayLog[] = [
            {
                date: '2026-12-07',
                sets: { step: [11, 11, 11], plank: [40, 40], squat: [10, 10] },
                rpe: 5,
                light: 'red',
                // "어느 운동이 아팠나요?" → step-up and squat; the plank did not hurt.
                painful: ['step', 'squat'],
            },
        ]
        const userEdit = SetPiece.forTime(
            asId('sp-plank-user'),
            exercise('plank'),
            30,
            {
                sets: 2,
                restSec: 30,
                validFrom: day('2026-12-14'),
                source: 'user',
            }
        ).unwrap()
        const plankV2 = SetPiece.restore(
            {
                ...userEdit.toProps(),
                revision: 2,
                supersedes: asId('sp-plank'),
            },
            exercise('plank')
        ).unwrap()
        const { input, stepGoal } = setup(days, { extraHistory: [plankV2] })
        const review = composer
            .compose(input, new SequentialIdGenerator())
            .unwrap()
        expect(review.adherence.ratio).toBeCloseTo(1 / 3)
        const stepDiff = review.diffs.find(
            (d) => d.exerciseId === stepGoal.exerciseId
        )
        // Red wins over everything, even low adherence.
        expect(stepDiff).toMatchObject({
            decision: { action: 'remove' },
            changed: true,
        })
        expect(stepDiff?.after).toBeUndefined()
        expect(review.proposedPlan.allSetPieceIds()).not.toContain(stepGoal.id)
        const squat = review.diffs.find((d) => d.name === '스쿼트')
        // Squat has an easier variant set up (sit-to-stand): swapped, not removed.
        expect(squat).toMatchObject({
            decision: { action: 'switchEasier' },
            after: { name: '의자 앉았다 일어서기' },
        })
        const plank = review.diffs.find((d) => d.name === '플랭크')
        expect(plank).toMatchObject({
            decision: { ruleId: 'user-edit' },
            after: { target: { seconds: 30 } },
        })
        expect(review.proposedPlan.allSetPieceIds()).toContain('sp-plank-user')
        expect(review.scheduleSuggestion).toMatchObject({
            fromDays: 3,
            // One trained day, but never below two days a week.
            toDays: 2,
            days: ['mon', 'wed'],
            reason: '주 3일 대신 2일로 줄일까요?',
        })
    })

    it('reports plateaus from six weeks of volumes', () => {
        const flat = (date: string): DayLog => ({
            date,
            sets: { plank: [40, 40] },
            rpe: 9,
        })
        const weeks = [
            '2026-11-02',
            '2026-11-09',
            '2026-11-16',
            '2026-11-23',
            '2026-11-30',
        ]
        const days: DayLog[] = ['2026-12-07', '2026-12-09', '2026-12-11'].map(
            (date) => ({ date, sets: { plank: [40, 40] }, rpe: 9 })
        )
        const previous = weeks.flatMap((w) => [
            flat(w),
            flat(day(w).addDays(2).toString()),
            flat(day(w).addDays(4).toString()),
        ])
        const { input } = setup(days, { previousDays: previous })
        const review = composer
            .compose(input, new SequentialIdGenerator())
            .unwrap()
        expect(review.plateaus.map((p) => p.reason)).toEqual([
            '플랭크: 5주째 제자리예요. 변형 운동을 해 보는 건 어때요?',
        ])
    })
})

describe('LongBreakRule (trial #4, I1)', () => {
    it('starts the week back at the recovery level; pain still comes first', () => {
        const goal = reps(step(), 'g', 10, 3)
        const away = { ...ctx({ goal, sets: [] }), weeksAway: 3 }
        const decided = chain.decide(away)
        expect(decided.ruleId).toBe('long-break')
        expect(decided.action).toBe('deload')
        // 3 sets × 0.65 → 2 sets.
        expect(decided.change).toEqual({ sets: 2 })
        expect(chain.decide({ ...away, weeksAway: 2 }).ruleId).toBe(
            'not-performed'
        )
        // A goal that was never trained has nothing to lose over a break.
        expect(chain.decide({ ...away, trainedBefore: false }).ruleId).toBe(
            'not-performed'
        )
        const hurt = {
            ...ctx({ goal, sets: [10], light: 'red' }),
            weeksAway: 4,
        }
        expect(chain.decide(hurt).ruleId).toBe('pain-red')
    })
})

describe('SoreAreaRule and EquipmentRule (trial #5, P6)', () => {
    it('a sore knee: the easier variant when it spares the knee, otherwise out', () => {
        const march = motion('march')
        const stepGoal = reps(step(), 'g1', 10, 2)
        const stepUp = {
            ...ctx({ goal: stepGoal, sets: [10, 10], variants: [march] }),
            soreAreas: ['knee'] as const,
        }
        expect(chain.decide(stepUp)).toMatchObject({
            ruleId: 'sore-area',
            action: 'switchEasier',
            switchTo: march.id,
            area: 'knee',
            reason: '무릎에 부담이 적은 제자리 걷기로 바꿔서 해요.',
        })
        const squat = motion('squat')
        const squatGoal = reps(exercise('squat'), 'g2', 10, 2)
        const decided = chain.decide({
            ...ctx({
                ex: squat,
                goal: squatGoal,
                sets: [10, 10],
                variants: [motion('sit-to-stand')],
            }),
            soreAreas: ['knee'],
        })
        // Sit-to-stand loads the knee too, so squats leave.
        expect(decided).toMatchObject({
            ruleId: 'sore-area',
            action: 'remove',
            reason: '무릎에 부담이 커서 다음 주 계획에서 빼요.',
        })
        expect(decided.stopped).toBeUndefined()
        // Red pain still comes first.
        expect(
            chain.decide({
                ...ctx({ goal: stepGoal, sets: [10], light: 'red' }),
                soreAreas: ['knee'],
            }).ruleId
        ).toBe('pain-red')
    })

    it('missing equipment: a doable easier variant, otherwise out', () => {
        const goal = reps(step(), 'g', 10, 2)
        expect(
            chain.decide({
                ...ctx({ goal, sets: [10, 10], variants: [motion('march')] }),
                equipment: [],
            })
        ).toMatchObject({ ruleId: 'equipment', action: 'switchEasier' })
        expect(
            chain.decide({ ...ctx({ goal, sets: [10, 10] }), equipment: [] })
        ).toMatchObject({ ruleId: 'equipment', action: 'remove' })
        expect(
            chain.decide({
                ...ctx({ goal, sets: [10, 10] }),
                equipment: ['stepBox'],
            }).ruleId
        ).not.toBe('equipment')
    })
})

describe('rehabilitation progression (FINAL F12: spec "초록 → 1~5% 늘림")', () => {
    it('grows at most 5 % a week on average: 10 reps → +1 every second week', () => {
        const rehab = progressionPolicyFor('rehab')
        expect(progressionPolicyFor('fitness')).toBe(DEFAULT_PROGRESSION_POLICY)
        const goal = reps(step(), 'g', 10, 2)
        const done = ctx({ goal, sets: [12, 12], rpe: 5 })
        // The fitness pace: an increase in the first week.
        expect(chain.decide(done).action).toBe('increase')
        // Rehab, first week at the goal: no increase.
        expect(chain.decide({ ...done, policy: rehab }).action).not.toBe(
            'increase'
        )
        // Rehab, second week at the goal: +1 (10 %, i.e. 5 % a week on average).
        const later = ctx({ goal, sets: [12, 12], rpe: 5 })
        const secondWeek = {
            ...later,
            week: { ...later.week, weekStart: goal.validFrom.addDays(7) },
            policy: rehab,
        }
        expect(chain.decide(secondWeek).change?.target).toEqual({
            type: 'reps',
            reps: 11,
        })
        // A 60 s hold grows by 3 s (5 %), not 6 s.
        const hold = SetPiece.forTime(asId('h'), exercise('plank'), 60, {
            sets: 2,
            restSec: 30,
            validFrom: day(W1),
            source: 'rule',
        }).unwrap()
        const held = ctx({
            ex: exercise('plank'),
            goal: hold,
            sets: [60, 60],
            rpe: 5,
        })
        expect(chain.decide({ ...held, policy: rehab }).change?.target).toEqual(
            { type: 'time', seconds: 63 }
        )
    })
})
