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
const reps = (key: string, id: string, amount: number) =>
    SetPiece.forReps(asId(id), motion(key), amount, {
        sets: 3,
        restSec: 45,
        validFrom: day('2026-11-30'),
        source: 'rule',
    }).unwrap()

describe('trial #3, N4 — a partial first week never becomes the schedule', () => {
    // Onboarded on Sunday 2026-12-06: the first week holds only that Sunday.
    const W0 = '2026-11-30'
    const sq = reps('squat', 'sq', 10)
    const br = reps('glute-bridge', 'br', 10)
    const goals = new Map([
        ['sq', sq],
        ['br', br],
    ])
    const plan0 = weekPlan('p0', W0, [sq.id, br.id], ['sun'])
    const sessions = [
        session(
            {
                date: '2026-12-06',
                sets: { sq: [10, 10, 10], br: [10, 10, 10] },
                rpe: 6,
                light: 'green',
            },
            goals
        ),
    ]
    const input = {
        plan: plan0,
        exercises: [motion('squat'), motion('glute-bridge')],
        histories: histories(sq, br),
        sessions,
    }
    const steady: Weekday[] = ['mon', 'wed', 'fri']

    it('without a layout the week is copied as it was (the old behaviour)', () => {
        const review = new WeeklyReviewComposer()
            .compose(input, new SequentialIdGenerator())
            .unwrap()
        expect(review.proposedPlan.plannedDays()).toEqual(['sun'])
    })

    it('with the steady layout every exercise lands on each steady day', () => {
        const review = new WeeklyReviewComposer()
            .compose(
                { ...input, layoutDays: steady },
                new SequentialIdGenerator()
            )
            .unwrap()
        const next = review.proposedPlan
        expect(next.plannedDays()).toEqual(steady)
        for (const d of steady) expect(next.setPiecesOn(d)).toHaveLength(2)
        expect(next.setPiecesOn('sun')).toHaveLength(0)
        // A re-laid week starts a new schedule: no "fewer days" suggestion.
        expect(review.scheduleSuggestion).toBeUndefined()
    })

    it('a layout equal to the reviewed days changes nothing', () => {
        const plain = new WeeklyReviewComposer()
            .compose(input, new SequentialIdGenerator())
            .unwrap()
        const same = new WeeklyReviewComposer()
            .compose(
                { ...input, layoutDays: ['sun'] },
                new SequentialIdGenerator()
            )
            .unwrap()
        expect(same.proposedPlan.days).toEqual(plain.proposedPlan.days)
        expect(same.scheduleSuggestion).toEqual(plain.scheduleSuggestion)
    })
})
