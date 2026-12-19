import { describe, expect, it } from 'vitest'
import {
    GoalHistory,
    LocalDate,
    SequentialIdGenerator,
    SetPiece,
    asId,
    type Exercise,
    type Weekday,
} from '@yo/domain'
import {
    DEFAULT_PROGRESSION_POLICY,
    GoalTrend,
    WeeklyReviewComposer,
    nextSeconds,
    type WeeklyReview,
} from '../index'
import { exercise, motion } from './fixtures'
import {
    histories,
    session,
    weekPlan,
    type DayLog,
} from './progression-fixtures'

const day = LocalDate.of
const W0 = '2026-11-30'
const W1 = '2026-12-07'
const composer = new WeeklyReviewComposer()
const datesOf = (weekStart: string, days: readonly Weekday[]) => {
    const order: Weekday[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']
    return days.map((d) => day(weekStart).addDays(order.indexOf(d)).toString())
}

function reps(
    key: string,
    id: string,
    amount: number,
    sets = 3,
    from = W0,
    source: 'rule' | 'user' = 'rule'
) {
    return SetPiece.forReps(asId(id), motion(key), amount, {
        sets,
        restSec: 45,
        validFrom: day(from),
        source,
    }).unwrap()
}

/** Reviews week W1 for one goal planned on `planned` days in both W0 and W1. */
function review(input: {
    goal: SetPiece
    ex: Exercise
    planned: readonly Weekday[]
    w0?: readonly DayLog[]
    w1: readonly DayLog[]
    extra?: {
        exercises?: readonly Exercise[]
        history?: readonly SetPiece[]
        plan1Pieces?: readonly SetPiece[]
        plan0Pieces?: readonly SetPiece[]
    }
}): WeeklyReview {
    const goals = new Map([
        ['x', input.goal],
        ...(input.extra?.plan1Pieces ?? []).map(
            (p, i) => [`p${i}`, p] as const
        ),
    ])
    const plan1 = weekPlan(
        'p1',
        W1,
        [input.goal.id, ...(input.extra?.plan1Pieces ?? []).map((p) => p.id)],
        input.planned
    )
    const plan0 = weekPlan(
        'p0',
        W0,
        [input.goal.id, ...(input.extra?.plan0Pieces ?? []).map((p) => p.id)],
        input.planned
    )
    const sessions = [...(input.w0 ?? []), ...input.w1].map((d) =>
        session(d, goals)
    )
    return composer
        .compose(
            {
                plan: plan1,
                previousPlan: plan0,
                exercises: [input.ex, ...(input.extra?.exercises ?? [])],
                histories: histories(
                    ...(input.extra?.history ?? [
                        input.goal,
                        ...(input.extra?.plan1Pieces ?? []),
                    ])
                ),
                sessions,
            },
            new SequentialIdGenerator()
        )
        .unwrap()
}
const on = (
    weekStart: string,
    days: readonly Weekday[],
    log: Omit<DayLog, 'date'>
): DayLog[] => datesOf(weekStart, days).map((date) => ({ ...log, date }))

describe('M3 — missed days are a schedule matter, not a too-hard goal', () => {
    const squat = motion('squat')
    const goal = reps('squat', 'g', 10)

    it('R1: 3 of 4 planned days with every set beaten, two weeks → increase', () => {
        const r = review({
            goal,
            ex: squat,
            planned: ['mon', 'tue', 'thu', 'sat'],
            w0: on(W0, ['mon', 'tue', 'thu'], {
                sets: { x: [12, 12, 12] },
                rpe: 6,
            }),
            w1: on(W1, ['mon', 'tue', 'thu'], {
                sets: { x: [12, 12, 12] },
                rpe: 6,
            }),
        })
        expect(r.adherence.ratio).toBe(0.75)
        expect(r.diffs[0]?.decision).toMatchObject({
            action: 'increase',
            change: { target: { reps: 12 } },
        })
    })

    it('R2: a skipped previous week never arms a cut', () => {
        const r = review({
            goal,
            ex: squat,
            planned: ['mon', 'wed', 'fri'],
            w0: [],
            w1: on(W1, ['mon', 'wed', 'fri'], {
                sets: { x: [10, 10, 10] },
                rpe: 7,
            }),
        })
        expect(r.diffs[0]?.decision.action).toBe('hold')
        const weak = review({
            goal,
            ex: squat,
            planned: ['mon', 'wed', 'fri'],
            w0: [],
            w1: on(W1, ['mon', 'wed', 'fri'], {
                sets: { x: [7, 7, 7] },
                rpe: 8,
            }),
        })
        expect(weak.diffs[0]?.decision.action).toBe('hold')
    })

    it('4 of 5 days, all met → increase; 2 trained days at 70 % twice → cut', () => {
        const five: Weekday[] = ['mon', 'tue', 'wed', 'thu', 'fri']
        const good = review({
            goal,
            ex: squat,
            planned: five,
            w1: on(W1, ['mon', 'tue', 'wed', 'thu'], {
                sets: { x: [11, 11, 11] },
                rpe: 7,
            }),
        })
        expect(good.diffs[0]?.decision.action).toBe('increase')
        const hard = review({
            goal,
            ex: squat,
            planned: ['mon', 'wed', 'fri'],
            w0: on(W0, ['mon', 'wed'], { sets: { x: [7, 7, 7] }, rpe: 8 }),
            w1: on(W1, ['mon', 'wed'], { sets: { x: [7, 7, 7] }, rpe: 8 }),
        })
        expect(hard.diffs[0]?.decision).toMatchObject({
            action: 'decrease',
            change: { target: { reps: 9 } },
        })
    })

    it('a previous week cut short by the schedule (< 60 %) does not count toward a cut', () => {
        const r = review({
            goal,
            ex: squat,
            planned: ['mon', 'tue', 'wed', 'thu', 'fri'],
            w0: on(W0, ['mon', 'tue'], { sets: { x: [7, 7, 7] }, rpe: 8 }),
            w1: on(W1, ['mon', 'tue', 'wed'], {
                sets: { x: [7, 7, 7] },
                rpe: 8,
            }),
        })
        expect(r.diffs[0]?.decision.action).toBe('hold')
    })
})

describe('M4 — lighter doses are never evidence for an increase', () => {
    const squat = motion('squat')

    it('R6: a poor-readiness day at dose 8 with 9 done does not raise a goal of 10', () => {
        const goal = reps('squat', 'g', 10, 1)
        const poor = { sleep: 3, fatigue: 3, pain: 0 }
        const r = review({
            goal,
            ex: squat,
            planned: ['mon', 'thu'],
            w1: on(W1, ['mon', 'thu'], {
                sets: { x: [9] },
                dose: 8,
                readiness: poor,
                rpe: 5,
            }),
        })
        expect(r.diffs[0]?.decision).toMatchObject({
            ruleId: 'adjusted-week',
            action: 'hold',
        })
    })

    it('a week of minimum sessions holds, never cuts', () => {
        const goal = reps('squat', 'g', 10, 3)
        const r = review({
            goal,
            ex: squat,
            planned: ['mon', 'wed', 'fri'],
            w0: on(W0, ['mon', 'wed', 'fri'], {
                sets: { x: [3] },
                minimal: true,
                dose: 3,
            }),
            w1: on(W1, ['mon', 'wed', 'fri'], {
                sets: { x: [3] },
                minimal: true,
                dose: 3,
            }),
        })
        expect(r.diffs[0]?.decision).toMatchObject({ action: 'hold' })
        expect(r.adherence.ratio).toBe(1)
    })

    it('m6: a bonus set below target does not hide a met week', () => {
        const goal = reps('squat', 'g', 10, 3)
        const r = review({
            goal,
            ex: squat,
            planned: ['mon'],
            w1: on(W1, ['mon'], { sets: { x: [12, 12, 12, 4] }, rpe: 6 }),
        })
        expect(r.diffs[0]?.decision.action).toBe('increase')
    })
})

describe('M5 — no increase under pain or exhaustion', () => {
    const step = motion('step-up')
    const mk = (
        prev: SetPiece,
        id: string,
        from: string,
        change: { sets?: number; target?: { type: 'reps'; reps: number } },
        source: 'rule' | 'user' = 'rule'
    ) =>
        new GoalHistory(prev.exerciseId, [prev])
            .revise(
                prev,
                asId(id),
                change,
                { validFrom: day(from), source },
                step
            )
            .unwrap()

    function deloaded() {
        const v1 = reps('step-up', 'v1', 10, 3, '2026-11-02')
        const h = [v1]
        const add = (
            id: string,
            from: string,
            change: Parameters<typeof mk>[3]
        ) => {
            const base = h.at(-1) as SetPiece
            const v = new GoalHistory(v1.exerciseId, h)
                .revise(
                    base,
                    asId(id),
                    change,
                    { validFrom: day(from), source: 'rule' },
                    step
                )
                .unwrap()
            h.push(v)
            return v
        }
        add('v2', '2026-11-09', { target: { type: 'reps', reps: 11 } })
        add('v3', '2026-11-16', { target: { type: 'reps', reps: 12 } })
        add('v4', '2026-11-23', { target: { type: 'reps', reps: 13 } })
        add('v5', W0, { sets: 2 }) // recovery week…
        const v6 = add('v6', W1, { sets: 2 }) // …and one more (same values)
        return { h, v6 }
    }

    it('R3: the return from a recovery week waits for a green, not-exhausted week', () => {
        const { h, v6 } = deloaded()
        const base = {
            goal: v6,
            ex: step,
            planned: ['mon', 'wed', 'fri'] as Weekday[],
            extra: { history: h },
        }
        // v6 equals v5 (same day count), so the recovery week is v5 → only v5 is "deloadedFrom" when it is current.
        const trend = new GoalTrend(
            new GoalHistory(v6.exerciseId, h.slice(0, 5))
        )
        expect(trend.deloadedFrom(day(W0), 3)?.id).toBe('v4')
        const v5 = h[4] as SetPiece
        const yellow = review({
            ...base,
            goal: v5,
            extra: { history: h.slice(0, 5) },
            w1: on(W1, ['mon', 'wed', 'fri'], {
                sets: { x: [13, 13] },
                rpe: 5,
                light: 'yellow',
            }),
        })
        expect(yellow.diffs[0]?.decision).toMatchObject({
            ruleId: 'deload-return',
            action: 'hold',
            reason: '회복 주간을 한 주 더 해요.',
        })
        const tired = review({
            ...base,
            goal: v5,
            extra: { history: h.slice(0, 5) },
            w1: on(W1, ['mon', 'wed', 'fri'], {
                sets: { x: [13, 13] },
                rpe: 9,
            }),
        })
        expect(tired.diffs[0]?.decision.action).toBe('hold')
        const fine = review({
            ...base,
            goal: v5,
            extra: { history: h.slice(0, 5) },
            w1: on(W1, ['mon', 'wed', 'fri'], {
                sets: { x: [13, 13] },
                rpe: 6,
            }),
        })
        expect(fine.diffs[0]?.decision).toMatchObject({
            action: 'restore',
            change: { sets: 3, target: { reps: 13 } },
        })
    })

    it("R4: a red light wins over the user raising next week; yellow keeps this week's goal", () => {
        const goal = reps('step-up', 'g', 10, 3, W1)
        const edit = mk(
            goal,
            'g-user',
            '2026-12-14',
            { target: { type: 'reps', reps: 14 } },
            'user'
        )
        const red = review({
            goal,
            ex: step,
            planned: ['mon', 'wed'],
            w1: on(W1, ['mon'], {
                sets: { x: [10, 10, 10] },
                rpe: 5,
                light: 'red',
            }),
            extra: { history: [goal, edit] },
        })
        expect(red.diffs[0]?.decision.ruleId).toBe('pain-red')
        expect(red.proposedPlan.allSetPieceIds()).not.toContain('g-user')
        const yellow = review({
            goal,
            ex: step,
            planned: ['mon', 'wed'],
            w1: on(W1, ['mon', 'wed'], {
                sets: { x: [11, 11, 11] },
                rpe: 5,
                light: 'yellow',
            }),
            extra: { history: [goal, edit] },
        })
        expect(yellow.diffs[0]).toMatchObject({
            decision: { ruleId: 'user-edit-held' },
            after: { target: { reps: 10 } },
        })
        expect(
            yellow.newGoals.map((g) => [g.revision, g.supersedes, g.amount])
        ).toEqual([[3, 'g-user', 10]])
        // A user edit that lowers the goal is kept even with yellow.
        const lower = mk(
            goal,
            'g-lower',
            '2026-12-14',
            { target: { type: 'reps', reps: 8 } },
            'user'
        )
        const kept = review({
            goal,
            ex: step,
            planned: ['mon'],
            w1: on(W1, ['mon'], { sets: { x: [10, 10, 10] }, light: 'yellow' }),
            extra: { history: [goal, lower] },
        })
        expect(kept.diffs[0]).toMatchObject({
            decision: { ruleId: 'user-edit' },
            after: { target: { reps: 8 } },
        })
    })
})

describe('M6 — growth within the spec caps', () => {
    it('R5: timed goals grow 5–10 % at most, at least 1 s', () => {
        for (let s = 20; s <= 60; s++) {
            for (const step of [0.05, 0.1]) {
                const next = nextSeconds(s, step, DEFAULT_PROGRESSION_POLICY)
                expect(next, `${s}s @${step}`).toBeGreaterThan(s)
                expect(next / s - 1, `${s}s @${step}`).toBeLessThanOrEqual(
                    0.1 + 1e-9
                )
            }
        }
        expect(nextSeconds(45, 0.1, DEFAULT_PROGRESSION_POLICY)).toBe(49)
        expect(nextSeconds(50, 0.1, DEFAULT_PROGRESSION_POLICY)).toBe(55)
    })

    it('R9: an aerobic exercise at its cap adds a set without exceeding +10 % weekly volume', () => {
        const step = motion('step-up')
        const cap = step.progression.repCap
        const goal = reps('step-up', 'g', cap, 3)
        const r = review({
            goal,
            ex: step,
            planned: ['mon'],
            w1: on(W1, ['mon'], { sets: { x: [cap, cap, cap] }, rpe: 6 }),
        })
        const after = r.diffs[0]?.after
        expect(r.diffs[0]?.decision.action).toBe('addSet')
        expect(after?.sets).toBe(4)
        const perSet = after?.target.type === 'reps' ? after.target.reps : 0
        const volume = (after?.sets ?? 0) * perSet
        expect(volume / (3 * cap)).toBeLessThanOrEqual(1.1)
        expect(volume).toBeGreaterThan(3 * cap)
    })
})

describe('B1 and M11 — variants with existing goals never collide', () => {
    it('a red squat whose easier variant already has history reuses that goal', () => {
        const squat = motion('squat')
        const sit = motion('sit-to-stand')
        const squatGoal = reps('squat', 'sq', 10, 3)
        const sitGoal = reps('sit-to-stand', 'st', 12, 2, '2026-11-02')
        const r = review({
            goal: squatGoal,
            ex: squat,
            planned: ['mon'],
            w1: on(W1, ['mon'], { sets: { x: [10, 10, 10] }, light: 'red' }),
            extra: { exercises: [sit], history: [squatGoal, sitGoal] },
        })
        expect(r.diffs[0]).toMatchObject({
            decision: { action: 'switchEasier' },
            after: { name: sit.name, target: { reps: 12 } },
        })
        expect(r.newGoals).toEqual([])
        expect(r.proposedPlan.allSetPieceIds()).toEqual(['st'])
    })

    it('a harder variant with history gets the next revision of its own history', () => {
        const sit = motion('sit-to-stand')
        const squat = motion('squat')
        const cap = sit.progression.repCap
        const max = sit.progression.maxSets
        const sitGoal = reps('sit-to-stand', 'st', cap, max)
        const squatOld = reps('squat', 'sq1', 10, 3, '2026-10-05')
        const squatV2 = new GoalHistory(squatOld.exerciseId, [squatOld])
            .revise(
                squatOld,
                asId('sq2'),
                { sets: 2 },
                { validFrom: day('2026-10-12'), source: 'user' },
                squat
            )
            .unwrap()
        const r = review({
            goal: sitGoal,
            ex: sit,
            planned: ['mon'],
            w1: on(W1, ['mon'], {
                sets: { x: Array.from({ length: max }, () => cap) },
                rpe: 6,
            }),
            extra: {
                exercises: [squat],
                history: [sitGoal, squatOld, squatV2],
            },
        })
        expect(r.diffs[0]?.decision.action).toBe('switchHarder')
        expect(
            r.newGoals.map((g) => [g.exerciseId, g.revision, g.supersedes])
        ).toEqual([[squat.id, 3, 'sq2']])
    })

    it('m10: an exercise that lost its template is converted, the rest of the review still works', () => {
        const step = motion('step-up')
        const plain = step.withoutMotionTemplate()
        const goal = reps('step-up', 'g', 10, 3)
        const r = review({
            goal,
            ex: plain,
            planned: ['mon'],
            w1: on(W1, ['mon'], { sets: { x: [12, 12, 12] }, rpe: 6 }),
        })
        expect(r.diffs[0]?.after?.target.type).toBe('time')
        expect(r.newGoals.every((g) => g.isCompatibleWith(plain))).toBe(true)
    })
})

describe('M8 — pain stops only what hurt, and the coach keeps leading', () => {
    const step = motion('step-up')
    const birdDog = exercise('bird-dog')
    const stepGoal = reps('step-up', 'sg', 10, 3)
    const birdGoal = SetPiece.forTime(asId('bg'), birdDog, 30, {
        sets: 2,
        restSec: 30,
        validFrom: day(W0),
        source: 'rule',
    }).unwrap()

    it('R8: only the exercise named as painful is removed', () => {
        const r = review({
            goal: stepGoal,
            ex: step,
            planned: ['mon'],
            w1: [
                {
                    date: W1,
                    sets: { x: [10, 10, 10], p0: [30, 30] },
                    light: 'red',
                    painful: ['x'],
                },
            ],
            extra: { exercises: [birdDog], plan1Pieces: [birdGoal] },
        })
        expect(r.diffs.map((d) => `${d.name}:${d.decision.action}`)).toEqual([
            '스텝업:remove',
            `${birdDog.name}:hold`,
        ])
        expect(r.proposedPlan.allSetPieceIds()).toEqual(['bg'])
        expect(r.restart).toBeUndefined()
    })

    it('an unanswered red session stops all its exercises; the review then asks for a gentle restart', () => {
        const r = review({
            goal: stepGoal,
            ex: step,
            planned: ['mon'],
            w1: [
                {
                    date: W1,
                    sets: { x: [10, 10, 10], p0: [30, 30] },
                    light: 'red',
                },
            ],
            extra: { exercises: [birdDog], plan1Pieces: [birdGoal] },
        })
        expect(r.proposedPlan.allSetPieceIds()).toEqual([])
        expect(r.restart?.excluded).toEqual([step.id, birdDog.id])
    })

    it('a removed exercise comes back gently the week after a pain-free week', () => {
        // W0: step-up and bird dog planned, step-up hurt. W1: only bird dog planned, no pain.
        const goals = new Map([
            ['x', stepGoal],
            ['b', birdGoal],
        ])
        const plan0 = weekPlan(
            'p0',
            W0,
            [stepGoal.id, birdGoal.id],
            ['mon', 'thu']
        )
        const plan1 = weekPlan('p1', W1, [birdGoal.id], ['mon', 'thu'])
        const sessions = [
            session(
                {
                    date: W0,
                    sets: { x: [10, 10, 10], b: [30, 30] },
                    light: 'red',
                    painful: ['x'],
                },
                goals
            ),
            session({ date: W1, sets: { b: [30, 30] }, light: 'green' }, goals),
        ]
        const r = composer
            .compose(
                {
                    plan: plan1,
                    previousPlan: plan0,
                    exercises: [step, birdDog],
                    histories: histories(stepGoal, birdGoal),
                    sessions,
                },
                new SequentialIdGenerator()
            )
            .unwrap()
        const back = r.diffs.find((d) => d.exerciseId === step.id)
        expect(back).toMatchObject({
            decision: { action: 'resume' },
            after: { target: { reps: 7 } },
        })
        expect(back?.before).toBeUndefined()
        expect(r.proposedPlan.setPiecesOn('thu')).toContain(
            r.newGoals.find((g) => g.exerciseId === step.id)?.id
        )
    })
})

describe('m5 — recovery weeks', () => {
    const step = motion('step-up')
    it('a 2-set goal deloads by amount (−35 %), not by halving the sets', () => {
        const v1 = reps('step-up', 'v1', 10, 2, '2026-11-09')
        const h = [v1]
        for (const [id, from, n] of [
            ['v2', '2026-11-16', 11],
            ['v3', '2026-11-23', 12],
            ['v4', W0, 13],
        ] as const) {
            h.push(
                new GoalHistory(v1.exerciseId, h)
                    .revise(
                        h.at(-1) as SetPiece,
                        asId(id),
                        { target: { type: 'reps', reps: n } },
                        { validFrom: day(from), source: 'rule' },
                        step
                    )
                    .unwrap()
            )
        }
        const v4 = h.at(-1) as SetPiece
        const r = review({
            goal: v4,
            ex: step,
            planned: ['mon'],
            w1: [],
            extra: { history: h },
        })
        // Not performed this week → hold (a skipped week is never a recovery week either).
        expect(r.diffs[0]?.decision.action).toBe('hold')
        const performed = review({
            goal: v4,
            ex: step,
            planned: ['mon'],
            w1: on(W1, ['mon'], { sets: { x: [14, 14] }, rpe: 6 }),
            extra: { history: h },
        })
        // v4 took effect on W0, so the streak at W1 is 3 increases: recovery week by amount.
        expect(performed.diffs[0]?.decision).toMatchObject({
            action: 'deload',
            change: { target: { reps: 8 } },
        })
    })

    it('a return from a recovery week is not counted as an increase', () => {
        const v1 = reps('step-up', 'v1', 10, 3, '2026-11-02')
        const h = [v1]
        const add = (
            id: string,
            from: string,
            change: { sets?: number; target?: { type: 'reps'; reps: number } }
        ) =>
            h.push(
                new GoalHistory(v1.exerciseId, h)
                    .revise(
                        h.at(-1) as SetPiece,
                        asId(id),
                        change,
                        { validFrom: day(from), source: 'rule' },
                        step
                    )
                    .unwrap()
            )
        add('v2', '2026-11-09', { target: { type: 'reps', reps: 11 } })
        add('v3', '2026-11-16', { target: { type: 'reps', reps: 12 } })
        add('v4', '2026-11-23', { target: { type: 'reps', reps: 13 } })
        add('v5', W0, { sets: 2 })
        add('v6', W1, { sets: 3 })
        expect(
            new GoalTrend(new GoalHistory(v1.exerciseId, h)).increaseStreak(
                day(W1)
            )
        ).toBe(0)
    })
})
