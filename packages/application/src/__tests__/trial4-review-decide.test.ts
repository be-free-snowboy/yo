import { WeekPlan, emptyWeekDays } from '@yo/domain'
import { describe, expect, it } from 'vitest'
import { createTestApplication } from '../testing'
import { seed, trained } from './fixtures'

describe('trial #4 — a proposal prepared before an edit is stale (E2)', () => {
    it('accepting it is refused; preparing again keeps the edit, and the history stays readable', async () => {
        const t = createTestApplication()
        const s = await seed(t.repos, [{ key: 'squat', sets: 2, reps: 10 }], {
            date: '2026-12-14',
            days: ['mon', 'wed', 'fri'],
        })
        await trained(
            t.repos,
            ['2026-12-14', '2026-12-16', '2026-12-18'],
            s.pieces,
            { rpe: 6, achieved: () => 12 }
        )
        t.clock.setLocal('2026-12-20', '20:00')
        const before = (await t.app.prepareReview.execute()).unwrap()
        expect(before.newGoals.map((g) => g.amount)).toEqual([12])
        // The user lowers next week's goal on the review screen…
        ;(
            await t.app.editGoal.execute({
                exerciseId: s.exercises[0]!.id,
                target: { type: 'reps', reps: 9 },
                effectiveFrom: before.weekStart,
            })
        ).unwrap()
        // …and the screen still holds the proposal made before the edit.
        const stale = await t.app.acceptReview.execute(before)
        expect(stale.ok ? 'accepted' : stale.error.code).toBe('review.stale')

        const again = (await t.app.prepareReview.execute()).unwrap()
        ;(await t.app.acceptReview.execute(again)).unwrap()
        const history = await t.repos.setPieces.historyFor(s.exercises[0]!.id)
        expect(history.all().map((v) => v.revision)).toEqual([1, 2])
        t.clock.setLocal('2026-12-21', '09:00')
        const today = (
            await t.app.today.execute({ cameraAvailable: false })
        ).unwrap()
        expect(today.items.map((i) => i.target)).toEqual([
            { type: 'reps', reps: 9 },
        ])
    })
})

describe('trial #4 — a restart week never brings back an archived exercise (E3)', () => {
    it('step-up archived earlier; every planned exercise hurt → the restart leaves it out', async () => {
        const t = createTestApplication()
        const s = await seed(
            t.repos,
            [
                { key: 'squat', sets: 2, reps: 10 },
                { key: 'plank', sets: 2, seconds: 30 },
                { key: 'step-up', sets: 2, reps: 10 },
            ],
            { date: '2026-12-14', days: ['mon', 'wed', 'fri'] }
        )
        // This week's plan no longer lists the step-up, which the user archived.
        const days = emptyWeekDays()
        for (const d of ['mon', 'wed', 'fri'] as const)
            days[d] = [s.pieces[0]!.id, s.pieces[1]!.id]
        await t.repos.plans.save(
            WeekPlan.create({ ...s.plan.toProps(), days }).unwrap()
        )
        ;(
            await t.app.archiveExercise.execute({
                exerciseId: s.exercises[2]!.id,
            })
        ).unwrap()
        await trained(t.repos, ['2026-12-14'], s.pieces.slice(0, 2), {
            rpe: 6,
            light: 'red',
        })
        t.clock.setLocal('2026-12-20', '20:00')
        const proposal = (await t.app.prepareReview.execute()).unwrap()
        expect(proposal.restart).toBeDefined()
        expect(proposal.newExercises.map((e) => e.id)).not.toContain(
            s.exercises[2]!.id
        )
        ;(await t.app.acceptReview.execute(proposal)).unwrap()
        expect(
            (await t.app.exercises.execute()).unwrap().map((e) => e.exercise.id)
        ).not.toContain(s.exercises[2]!.id)
        t.clock.setLocal('2026-12-21', '09:00')
        expect(
            (await t.app.today.execute({ cameraAvailable: false })).unwrap()
                .items.length
        ).toBeGreaterThan(0)
    })
})
