import { describe, expect, it } from 'vitest'
import {
    LocalDate,
    SequentialIdGenerator,
    SetPiece,
    asId,
    type Weekday,
} from '@yo/domain'
import { WeeklyReviewComposer } from '../index'
import { motion } from './fixtures'
import { histories, session, weekPlan } from './progression-fixtures'

const day = LocalDate.of
const ORDER: Weekday[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']
const dateOf = (weekStart: string, d: Weekday) =>
    day(weekStart).addDays(ORDER.indexOf(d)).toString()
const reps = (key: string, id: string, amount: number) =>
    SetPiece.forReps(asId(id), motion(key), amount, {
        sets: 3,
        restSec: 45,
        validFrom: day('2026-11-30'),
        source: 'rule',
    }).unwrap()

describe('trial #3, N2 — an exercise paused for pain is never lost', () => {
    const W0 = '2026-11-30'
    const W1 = '2026-12-07'
    const W2 = '2026-12-14'
    const squat = motion('squat')
    const bridge = motion('glute-bridge')
    const calf = motion('calf-raise')
    const sq = reps('squat', 'sq', 10)
    const br = reps('glute-bridge', 'br', 10)
    const cf = reps('calf-raise', 'cf', 12)
    const goals = new Map([
        ['sq', sq],
        ['br', br],
        ['cf', cf],
    ])
    const days: Weekday[] = ['mon', 'thu']
    const train = (
        weekStart: string,
        sets: Record<string, number[]>,
        painful?: string[]
    ) =>
        days.map((d) =>
            session(
                {
                    date: dateOf(weekStart, d),
                    sets,
                    rpe: 6,
                    light: painful ? 'red' : 'green',
                    ...(painful ? { painful } : {}),
                },
                goals
            )
        )
    const ten = [10, 10, 10]
    const s0 = train(W0, { sq: ten, br: ten, cf: [12, 12, 12] }, ['sq'])
    const s1 = train(W1, { br: ten, cf: [12, 12, 12] }, ['br'])
    const s2 = train(W2, { cf: [12, 12, 12] })
    const plan0 = weekPlan('p0', W0, [sq.id, br.id, cf.id], days)
    const plan1 = weekPlan('p1', W1, [br.id, cf.id], days)
    const plan2 = weekPlan('p2', W2, [cf.id], days)
    const exercises = [squat, bridge, calf]
    const composer = new WeeklyReviewComposer()

    it('a red on another exercise postpones the return; the next pain-free week brings both back', () => {
        const r1 = composer
            .compose(
                {
                    plan: plan1,
                    previousPlan: plan0,
                    exercises,
                    histories: histories(sq, br, cf),
                    sessions: [...s0, ...s1],
                },
                new SequentialIdGenerator()
            )
            .unwrap()
        // Squat still paused (bridge hurt this week), bridge removed, calf continues.
        expect(
            r1.diffs.map((d) => `${d.exerciseId}:${d.decision.action}`)
        ).toEqual([`${bridge.id}:remove`, expect.stringMatching(/calf-raise/)])
        expect(r1.diffs.some((d) => d.exerciseId === squat.id)).toBe(false)

        const r2 = composer
            .compose(
                {
                    plan: plan2,
                    previousPlan: plan1,
                    exercises,
                    histories: histories(sq, br, cf),
                    sessions: [...s0, ...s1, ...s2],
                },
                new SequentialIdGenerator()
            )
            .unwrap()
        const resumed = r2.diffs.filter((d) => d.decision.action === 'resume')
        expect(resumed.map((d) => d.exerciseId).toSorted()).toEqual(
            [bridge.id, squat.id].toSorted()
        )
        // Gently: the recovery level (65 % of 10 → 7), on the days it was trained.
        for (const d of resumed)
            expect(d.after?.target).toEqual({ type: 'reps', reps: 7 })
        const squatPiece = r2.newGoals.find((g) => g.exerciseId === squat.id)!
        expect(
            r2.proposedPlan
                .plannedDays()
                .filter((d) =>
                    r2.proposedPlan.setPiecesOn(d).includes(squatPiece.id)
                )
        ).toEqual(days)
    })

    it('a restart week also leaves out exercises still paused from an earlier red', () => {
        const only = weekPlan('p1b', W1, [br.id], days)
        const r = composer
            .compose(
                {
                    plan: only,
                    previousPlan: plan0,
                    exercises,
                    histories: histories(sq, br, cf),
                    sessions: [...s0, ...train(W1, { br: ten }, ['br'])],
                },
                new SequentialIdGenerator()
            )
            .unwrap()
        expect(r.restart?.excluded.toSorted()).toEqual(
            [bridge.id, squat.id].toSorted()
        )
    })
})

describe('trial #3, N6 — the latest user edit for next week is the one kept', () => {
    it('a user who edits next week twice gets the second edit, not the first', () => {
        const W1 = '2026-12-07'
        const W2 = '2026-12-14'
        const squat = motion('squat')
        const g1 = SetPiece.forReps(asId('g1'), squat, 10, {
            sets: 3,
            restSec: 45,
            validFrom: day(W1),
            source: 'rule',
        }).unwrap()
        const base = histories(g1).get(squat.id)!
        const first = base
            .revise(
                g1,
                asId('edit-1'),
                { target: { type: 'reps', reps: 14 } },
                { validFrom: day(W2), source: 'user' },
                squat
            )
            .unwrap()
        const withFirst = base.append(first)
        const second = withFirst
            .revise(
                first,
                asId('edit-2'),
                { target: { type: 'reps', reps: 11 } },
                { validFrom: day(W2), source: 'user' },
                squat
            )
            .unwrap()
        const goals = new Map([['x', g1]])
        const r = new WeeklyReviewComposer()
            .compose(
                {
                    plan: weekPlan('p1', W1, [g1.id], ['mon', 'thu']),
                    exercises: [squat],
                    histories: new Map([[squat.id, withFirst.append(second)]]),
                    sessions: (['mon', 'thu'] as Weekday[]).map((d) =>
                        session(
                            {
                                date: dateOf(W1, d),
                                sets: { x: [10, 10, 10] },
                                rpe: 6,
                                light: 'green',
                            },
                            goals
                        )
                    ),
                },
                new SequentialIdGenerator()
            )
            .unwrap()
        expect(r.proposedPlan.allSetPieceIds()).toEqual([second.id])
        expect(r.diffs[0]?.after?.target).toEqual({ type: 'reps', reps: 11 })
        expect(r.newGoals).toEqual([])
    })
})
