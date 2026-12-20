import { describe, expect, it } from 'vitest'
import { SetPiece, asId } from '@yo/domain'
import { createTestApplication } from '../testing'
import { day, library, onboard, seed, trained } from './fixtures'

describe('edge cases across use cases', () => {
    it('today without any plan uses the profile week for the rings', async () => {
        const t = createTestApplication()
        await seed(t.repos, [{ key: 'plank', sets: 1 }], { date: '2026-11-02' })
        const today = (
            await t.app.today.execute({ cameraAvailable: false })
        ).unwrap()
        expect(today.planId).toBeUndefined()
        expect(today.weekRings).toBeUndefined()
        expect(today.items).toEqual([])
        expect(today.dayRings.planned).toBe(false)
    })

    it('a poor day keeps an exercise whose easier variant has no goal or is not set up', async () => {
        const t = createTestApplication()
        await seed(t.repos, [{ key: 'squat', sets: 3, reps: 10 }])
        // sit-to-stand exists but without any goal.
        await t.repos.exercises.save(
            library.instantiate('sit-to-stand').unwrap()
        )
        const r = (
            await t.app.checkReadiness.execute({
                sleep: 3,
                fatigue: 3,
                pain: 0,
                cameraAvailable: true,
            })
        ).unwrap()
        expect(r.items[0]?.exercise.id).toBe('ex.squat')
    })

    it('a planned goal that can no longer be trained (reps without template) is left out of today', async () => {
        const t = createTestApplication()
        await seed(t.repos, [
            { key: 'squat', sets: 3, reps: 10 },
            { key: 'plank', sets: 1, seconds: 30 },
        ])
        const squat = (await t.repos.exercises.get(asId('ex.squat')))!
        await t.repos.exercises.save(squat.withoutMotionTemplate())
        const today = (
            await t.app.today.execute({ cameraAvailable: true })
        ).unwrap()
        expect(today.items.map((i) => i.exerciseId)).toEqual(['ex.plank'])
    })

    it('archived exercises leave today but stay in the review of their week', async () => {
        const t = createTestApplication()
        const { pieces } = await seed(
            t.repos,
            [
                { key: 'squat', sets: 2, reps: 10 },
                { key: 'plank', sets: 2, seconds: 30 },
            ],
            { date: '2026-12-14', days: ['mon', 'wed', 'fri'] }
        )
        await trained(t.repos, ['2026-12-14'], pieces)
        await t.repos.exercises.archive(asId('ex.squat'))
        t.clock.setLocal('2026-12-16', '09:00')
        const today = (
            await t.app.today.execute({ cameraAvailable: false })
        ).unwrap()
        expect(today.items.map((i) => i.exerciseId)).toEqual(['ex.plank'])
        t.clock.setLocal('2026-12-20', '20:00')
        const proposal = (await t.app.prepareReview.execute()).unwrap()
        expect(proposal.review.weeks.map((w) => w.exercise.id)).toContain(
            'ex.squat'
        )
        const report = (
            await t.app.weekReport.execute({ weekStart: day('2026-12-14') })
        ).unwrap()
        expect(report.muscleBalance.length).toBeGreaterThan(0)
    })

    it('the exercise list shows template status after onboarding', async () => {
        const t = createTestApplication()
        await onboard(t)
        const list = (await t.app.exercises.execute()).unwrap()
        const stepUp = list.find((e) => e.exercise.id === 'ex.step-up')
        expect(stepUp).toMatchObject({ hasTemplate: true, needsTrial: true })
        expect(list.every((e) => e.goal !== undefined)).toBe(true)
    })

    it('an exercise whose only goal starts later still lists it', async () => {
        const t = createTestApplication()
        await seed(t.repos, [])
        const ex = library.instantiate('wall-sit').unwrap()
        await t.repos.exercises.save(ex)
        await t.repos.setPieces.save(
            SetPiece.forTime(asId('sp.later'), ex, 30, {
                sets: 2,
                restSec: 30,
                validFrom: day('2027-01-04'),
                source: 'user',
            }).unwrap()
        )
        const list = (await t.app.exercises.execute()).unwrap()
        expect(list[0]?.goal?.id).toBe('sp.later')
    })
})
