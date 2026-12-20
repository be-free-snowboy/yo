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
        validFrom: day('2026-12-07'),
        source: 'rule',
    }).unwrap()

/**
 * Found by the e2e AI journey: squats stopped for pain in a Mon/Wed/Fri week; the next
 * week's schedule moved to Mon/Wed/Sun (the AI's placement, or a schedule the user
 * took). After that pain-free week the squats came back on their old days — Friday
 * included — so the plan grew a fourth training day with squats alone, outside the
 * schedule the user had accepted. A resumed exercise follows the current schedule,
 * as often as it was trained before.
 */
describe('a resumed exercise comes back on the current schedule', () => {
    const W1 = '2026-12-07'
    const W2 = '2026-12-14'
    const sq = reps('squat', 'sq', 10)
    const br = reps('glute-bridge', 'br', 10)
    const goals = new Map([
        ['sq', sq],
        ['br', br],
    ])
    const ten = [10, 10, 10]
    const before: Weekday[] = ['mon', 'wed', 'fri']
    const after: Weekday[] = ['mon', 'wed', 'sun']
    const s1 = before.map((d) =>
        session(
            {
                date: dateOf(W1, d),
                sets: { sq: ten, br: ten },
                rpe: 6,
                ...(d === 'fri'
                    ? { light: 'red' as const, painful: ['sq'] }
                    : { light: 'green' as const }),
            },
            goals
        )
    )
    const s2 = after.map((d) =>
        session(
            { date: dateOf(W2, d), sets: { br: ten }, rpe: 6, light: 'green' },
            goals
        )
    )
    const review = (plan2Days: Weekday[]) =>
        new WeeklyReviewComposer()
            .compose(
                {
                    plan: weekPlan('p2', W2, [br.id], plan2Days),
                    previousPlan: weekPlan('p1', W1, [sq.id, br.id], before),
                    exercises: [motion('squat'), motion('glute-bridge')],
                    histories: histories(sq, br),
                    sessions: [...s1, ...s2],
                },
                new SequentialIdGenerator()
            )
            .unwrap()

    it('on the days of the moved schedule, never on a day the plan dropped', () => {
        const r = review(after)
        const squat = r.newGoals.find((g) => g.exerciseId === 'ex.squat')!
        expect(
            r.diffs.find((d) => d.exerciseId === 'ex.squat')?.decision.action
        ).toBe('resume')
        expect(r.proposedPlan.plannedDays()).toEqual(after)
        expect(
            r.proposedPlan
                .plannedDays()
                .filter((d) => r.proposedPlan.setPiecesOn(d).includes(squat.id))
        ).toEqual(after)
    })

    it('as often as before, but no more often than the schedule allows', () => {
        const r = review(['tue', 'sat'])
        const squat = r.newGoals.find((g) => g.exerciseId === 'ex.squat')!
        expect(r.proposedPlan.plannedDays()).toEqual(['tue', 'sat'])
        expect(
            r.proposedPlan
                .plannedDays()
                .filter((d) => r.proposedPlan.setPiecesOn(d).includes(squat.id))
        ).toEqual(['tue', 'sat'])
    })
})
