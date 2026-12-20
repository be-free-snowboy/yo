import { FirstWeekPlanner } from '@yo/coach'
import { UserProfile, type SetPiece } from '@yo/domain'
import { describe, expect, it } from 'vitest'
import { createTestApplication } from '../testing'
import { library, onboard, trained } from './fixtures'

describe('trial #3, N4 — onboarding on a Sunday', () => {
    it('the first review lays next week on the steady training days', async () => {
        const t = createTestApplication()
        t.clock.setLocal('2026-12-13', '09:00') // a Sunday
        const first = await onboard(t)
        expect(first.plan.plannedDays()).toEqual(['sun'])

        const pieces: SetPiece[] = []
        for (const id of first.plan.allSetPieceIds()) {
            const piece = await t.repos.setPieces.get(id)
            if (piece) pieces.push(piece)
        }
        await trained(t.repos, ['2026-12-13'], pieces, { rpe: 6 })
        t.clock.setLocal('2026-12-13', '20:00')

        const proposal = (await t.app.prepareReview.execute()).unwrap()
        const steady = new FirstWeekPlanner(library).trainingDays([
            'mon',
            'wed',
            'fri',
            'sun',
        ])
        expect(steady.length).toBeGreaterThan(1)
        expect(proposal.plan.plannedDays()).toEqual(steady)
        const perDay = steady.map((d) => proposal.plan.setPiecesOn(d).length)
        expect(new Set(perDay).size).toBe(1)
        expect(perDay[0]).toBeGreaterThan(0)
        expect(proposal.review.scheduleSuggestion).toBeUndefined()
    })

    it('a steady week keeps its own days (no re-layout)', async () => {
        const t = createTestApplication()
        t.clock.setLocal('2026-12-14', '09:00') // a Monday: a full first week
        const first = await onboard(t, { availableDays: ['tue', 'thu'] })
        const days = first.plan.plannedDays()
        const pieces: SetPiece[] = []
        for (const id of first.plan.allSetPieceIds()) {
            const piece = await t.repos.setPieces.get(id)
            if (piece) pieces.push(piece)
        }
        await trained(t.repos, ['2026-12-15', '2026-12-17'], pieces, {
            rpe: 6,
        })
        t.clock.setLocal('2026-12-20', '20:00')
        const proposal = (await t.app.prepareReview.execute()).unwrap()
        expect(proposal.plan.plannedDays()).toEqual(days)
    })

    it('a week planned on days the user no longer has is re-laid on the new days', async () => {
        const t = createTestApplication()
        t.clock.setLocal('2026-12-14', '09:00')
        const first = await onboard(t, { availableDays: ['tue', 'thu'] })
        const pieces: SetPiece[] = []
        for (const id of first.plan.allSetPieceIds()) {
            const piece = await t.repos.setPieces.get(id)
            if (piece) pieces.push(piece)
        }
        await trained(t.repos, ['2026-12-15', '2026-12-17'], pieces, {
            rpe: 6,
        })
        const profile = await t.repos.profile.get()
        await t.repos.profile.save(
            UserProfile.create({
                ...profile!,
                availableDays: ['mon', 'sat'],
            }).unwrap()
        )
        t.clock.setLocal('2026-12-20', '20:00')
        const proposal = (await t.app.prepareReview.execute()).unwrap()
        expect(proposal.plan.plannedDays()).toEqual(['mon', 'sat'])
    })

    it('keeping the current goals after a partial first week also uses the steady days', async () => {
        const t = createTestApplication()
        t.clock.setLocal('2026-12-13', '09:00')
        const first = await onboard(t)
        const pieces: SetPiece[] = []
        for (const id of first.plan.allSetPieceIds()) {
            const piece = await t.repos.setPieces.get(id)
            if (piece) pieces.push(piece)
        }
        await trained(t.repos, ['2026-12-13'], pieces, { rpe: 6 })
        t.clock.setLocal('2026-12-13', '20:00')
        const proposal = (await t.app.prepareReview.execute()).unwrap()
        const kept = (await t.app.keepCurrentGoals.execute(proposal)).unwrap()
        expect(kept.plan.plannedDays()).toEqual(proposal.layoutDays)
        expect(kept.plan.plannedDays().length).toBeGreaterThan(1)
    })
})
