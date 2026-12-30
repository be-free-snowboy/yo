import { describe, expect, it } from 'vitest'
import {
    LocalDate,
    SequentialIdGenerator,
    SetPiece,
    asId,
    type Weekday,
} from '@yo/domain'
import { WeeklyReviewComposer } from '../index'
import { exercise, motion } from './fixtures'
import { histories, session, weekPlan } from './progression-fixtures'

const day = LocalDate.of
const ORDER: Weekday[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']
const days: Weekday[] = ['mon', 'thu']
const dateOf = (weekStart: string, d: Weekday) =>
    day(weekStart).addDays(ORDER.indexOf(d)).toString()
const shape = { sets: 2, restSec: 30, validFrom: day('2026-11-30') } as const

/** Reviews `weekStart` with the goal standing since 2026-11-30, done in full at RPE 6. */
function review(
    goal: SetPiece,
    key: string,
    weekStart: string,
    amount: number
) {
    const goals = new Map([[key, goal]])
    const sessions = days.map((d) =>
        session(
            {
                date: dateOf(weekStart, d),
                sets: { [key]: [amount + 2, amount + 2] },
                rpe: 6,
                light: 'green',
            },
            goals
        )
    )
    const ex = key === 'plank' ? exercise('plank') : motion(key)
    return new WeeklyReviewComposer()
        .compose(
            {
                plan: weekPlan(`p-${weekStart}`, weekStart, [goal.id], days),
                exercises: [ex],
                histories: histories(goal),
                sessions,
            },
            new SequentialIdGenerator()
        )
        .unwrap()
}

describe('trial #3, N8 — small goals still grow, within the weekly cap on average', () => {
    it('a 5 s hold holds one week, then grows by 1 s', () => {
        const plank = SetPiece.forTime(asId('pl'), exercise('plank'), 5, {
            ...shape,
            source: 'rule',
        }).unwrap()
        const first = review(plank, 'plank', '2026-11-30', 5)
        expect(first.diffs[0]?.after?.target).toEqual({
            type: 'time',
            seconds: 5,
        })
        const second = review(plank, 'plank', '2026-12-07', 5)
        expect(second.diffs[0]?.decision.action).toBe('increase')
        expect(second.diffs[0]?.after?.target).toEqual({
            type: 'time',
            seconds: 6,
        })
    })

    it('a 9 s hold also needs two weeks for +1 s; 10 s grows every week', () => {
        const nine = SetPiece.forTime(asId('pl9'), exercise('plank'), 9, {
            ...shape,
            source: 'rule',
        }).unwrap()
        expect(
            review(nine, 'plank', '2026-11-30', 9).diffs[0]?.decision.action
        ).not.toBe('increase')
        expect(
            review(nine, 'plank', '2026-12-07', 9).diffs[0]?.after?.target
        ).toEqual({ type: 'time', seconds: 10 })
        const ten = SetPiece.forTime(asId('pl10'), exercise('plank'), 10, {
            ...shape,
            source: 'rule',
        }).unwrap()
        expect(
            review(ten, 'plank', '2026-11-30', 10).diffs[0]?.after?.target
        ).toEqual({ type: 'time', seconds: 11 })
    })

    it('an aerobic rep goal under 10 never jumps more than 10 % in one week', () => {
        const piece = SetPiece.forReps(asId('su'), motion('step-up'), 8, {
            ...shape,
            source: 'user',
        }).unwrap()
        const first = review(piece, 'step-up', '2026-11-30', 8)
        expect(first.diffs[0]?.decision.action).not.toBe('increase')
        const second = review(piece, 'step-up', '2026-12-07', 8)
        expect(second.diffs[0]?.after?.target).toEqual({
            type: 'reps',
            reps: 9,
        })
    })
})
