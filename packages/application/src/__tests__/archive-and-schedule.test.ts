import { asId } from '@yo/domain'
import { describe, expect, it } from 'vitest'
import { createTestApplication } from '../testing'
import { seed, trained } from './fixtures'

describe('ArchiveExercise (운동 보관)', () => {
    it('leaves today and the next plan, keeps its history for reports', async () => {
        const t = createTestApplication()
        const seeded = await seed(
            t.repos,
            [
                { key: 'squat', sets: 2, reps: 10 },
                { key: 'plank', sets: 2, seconds: 30 },
            ],
            { date: '2026-12-14', days: ['mon', 'wed', 'fri'] }
        )
        await trained(t.repos, ['2026-12-14', '2026-12-16'], seeded.pieces, {
            rpe: 6,
        })
        t.clock.setLocal('2026-12-17', '09:00')
        ;(
            await t.app.archiveExercise.execute({
                exerciseId: asId('ex.plank'),
            })
        ).unwrap()
        const exercises = (await t.app.exercises.execute()).unwrap()
        expect(exercises.map((e) => e.exercise.id)).not.toContain('ex.plank')
        // History stays.
        expect(
            (await t.repos.setPieces.historyFor(asId('ex.plank'))).all().length
        ).toBeGreaterThan(0)

        t.clock.setLocal('2026-12-20', '20:00')
        const proposal = (await t.app.prepareReview.execute()).unwrap()
        const plank = proposal.review.diffs.find(
            (d) => d.exerciseId === 'ex.plank'
        )
        expect(plank?.decision).toMatchObject({
            ruleId: 'archived',
            action: 'remove',
        })
        const ids = proposal.plan.allSetPieceIds()
        const pieces = await Promise.all(
            ids.map((id) => t.repos.setPieces.get(id))
        )
        expect(pieces.some((p) => p?.exerciseId === 'ex.plank')).toBe(false)
        expect(pieces.some((p) => p?.exerciseId === 'ex.squat')).toBe(true)
    })

    it('refuses an unknown or the last active exercise', async () => {
        const t = createTestApplication()
        await seed(t.repos, [{ key: 'squat', sets: 2, reps: 10 }], {
            date: '2026-12-14',
            days: ['mon'],
        })
        const unknown = await t.app.archiveExercise.execute({
            exerciseId: asId('ex.nope'),
        })
        expect(!unknown.ok && unknown.error.code).toBe('exercise.not_found')
        const last = await t.app.archiveExercise.execute({
            exerciseId: asId('ex.squat'),
        })
        expect(!last.ok && last.error.code).toBe('exercise.last')
    })
})

describe('ApplyScheduleSuggestion (주 N일 → M일)', () => {
    it('lays the proposal on the suggested days, then accepting activates it', async () => {
        const t = createTestApplication()
        const seeded = await seed(
            t.repos,
            [
                { key: 'squat', sets: 2, reps: 10 },
                { key: 'plank', sets: 2, seconds: 30 },
            ],
            { date: '2026-12-14', days: ['mon', 'wed', 'fri'] }
        )
        // Trained only once of three planned days: the review suggests fewer days.
        await trained(t.repos, ['2026-12-16'], seeded.pieces, { rpe: 6 })
        t.clock.setLocal('2026-12-20', '20:00')
        const proposal = (await t.app.prepareReview.execute()).unwrap()
        const suggestion = proposal.review.scheduleSuggestion
        expect(suggestion).toBeDefined()
        const applied = (
            await t.app.applyScheduleSuggestion.execute(proposal)
        ).unwrap()
        expect(applied.plan.plannedDays()).toEqual(suggestion?.days)
        expect(applied.review.scheduleSuggestion).toBeUndefined()
        const decided = (await t.app.acceptReview.execute(applied)).unwrap()
        expect(decided.plan.plannedDays()).toEqual(suggestion?.days)
        expect(decided.plan.status).toBe('active')
    })

    it('says so when there is no suggestion', async () => {
        const t = createTestApplication()
        const seeded = await seed(
            t.repos,
            [{ key: 'squat', sets: 2, reps: 10 }],
            {
                date: '2026-12-14',
                days: ['mon', 'wed'],
            }
        )
        await trained(t.repos, ['2026-12-14', '2026-12-16'], seeded.pieces, {
            rpe: 6,
        })
        t.clock.setLocal('2026-12-20', '20:00')
        const proposal = (await t.app.prepareReview.execute()).unwrap()
        const result = await t.app.applyScheduleSuggestion.execute(proposal)
        expect(!result.ok && result.error.code).toBe('review.no_suggestion')
    })
})
