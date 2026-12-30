import { describe, expect, it } from 'vitest'
import { FormCoach, type FormCue, type ReviewedRep } from '../voice'

const rep = (
    n: number,
    issues: readonly FormCue[] = [],
    more: Partial<ReviewedRep> = {}
): ReviewedRep => ({ at: n * 4000, full: true, issues, ...more })

describe('FormCoach', () => {
    it('speaks about a fault that comes back, not about a slip', () => {
        const coach = new FormCoach()
        expect(coach.review(rep(1, ['trunk']))).toBeNull()
        expect(coach.review(rep(2))).toBeNull()
        expect(coach.review(rep(3, ['trunk']))).toEqual({
            kind: 'correct',
            cue: 'trunk',
        })
    })

    it('says when it is fixed', () => {
        const coach = new FormCoach()
        coach.review(rep(1, ['trunk']))
        coach.review(rep(2, ['trunk']))
        expect(coach.review(rep(3))).toEqual({ kind: 'fixed', cue: 'trunk' })
    })

    it('never praises or counts as clean what it could not see', () => {
        const coach = new FormCoach()
        coach.review(rep(1, ['trunk']))
        coach.review(rep(2, ['trunk']))
        expect(coach.review(rep(3, [], { unseen: ['trunk'] }))).toBeNull()
        expect(coach.summary()).toEqual({ reps: 3, clean: 0, focus: 'trunk' })
        expect(coach.review(rep(4))).toEqual({ kind: 'fixed', cue: 'trunk' })
        expect(coach.summary().clean).toBe(1)
    })

    it('says one thing, the most important first', () => {
        const coach = new FormCoach()
        coach.review(rep(1, ['trunk', 'tempo']))
        expect(coach.review(rep(2, ['tempo', 'trunk']))).toEqual({
            kind: 'correct',
            cue: 'trunk',
        })
    })

    it('leaves quiet repetitions between corrections and stops after three', () => {
        const coach = new FormCoach()
        const spoken: number[] = []
        for (let i = 1; i <= 20; i++)
            if (coach.review(rep(i, ['trunk']))) spoken.push(i)
        expect(spoken).toEqual([2, 4, 6])
    })

    it('does not push for range in rehabilitation', () => {
        const coach = new FormCoach({ gentle: true })
        for (let i = 1; i <= 5; i++)
            expect(coach.review(rep(i, ['depth']))).toBeNull()
        expect(coach.summary().clean).toBe(5)
    })
})
