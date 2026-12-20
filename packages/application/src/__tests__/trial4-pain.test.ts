import { WeekPlan, asId, emptyWeekDays } from '@yo/domain'
import { describe, expect, it } from 'vitest'
import { createTestApplication } from '../testing'
import { seed, trained } from './fixtures'

describe('trial #4 — red pain stops the exercise for the rest of the week (F1)', () => {
    it('red squat on Monday is not offered on Wednesday; the plank still is', async () => {
        const t = createTestApplication()
        const s = await seed(
            t.repos,
            [
                { key: 'squat', sets: 2, reps: 10 },
                { key: 'plank', sets: 2, seconds: 30 },
            ],
            { date: '2026-12-14', days: ['mon', 'wed', 'fri'] }
        )
        const [monday] = await trained(t.repos, ['2026-12-14'], s.pieces, {
            rpe: 6,
        })
        t.clock.setLocal('2026-12-14', '20:00')
        const verdict = (
            await t.app.workoutSummary.execute({
                sessionId: monday!.id,
                painAfter: 8,
            })
        ).unwrap()
        expect(verdict.verdict.light).toBe('red')
        await t.app.painfulExercises.execute({
            sessionId: monday!.id,
            exerciseIds: [s.exercises[0]!.id],
        })

        t.clock.setLocal('2026-12-16', '09:00')
        const today = (
            await t.app.today.execute({ cameraAvailable: false })
        ).unwrap()
        expect(today.items.map((i) => i.name)).toEqual(['플랭크'])
        expect(today.painPaused).toEqual([
            { exerciseId: s.exercises[0]!.id, name: '스쿼트' },
        ])
        const started = (
            await t.app.workout.start({ cameraAvailable: false })
        ).unwrap()
        expect(started.exerciseName).toBe('플랭크')
    })

    it('a red light of an earlier plan week does not hold the exercise back', async () => {
        const t = createTestApplication()
        const s = await seed(t.repos, [{ key: 'squat', sets: 2, reps: 10 }], {
            date: '2026-12-07',
            days: ['mon'],
        })
        await trained(t.repos, ['2026-12-07'], s.pieces, {
            rpe: 6,
            light: 'red',
        })
        // It came back after a pain-free week (trial #3, N2) in a later plan.
        const days = emptyWeekDays()
        days.wed = [s.pieces[0]!.id]
        await t.repos.plans.save(
            WeekPlan.create({
                id: asId('plan.later'),
                weekStart: s.weekStart.addDays(14),
                days,
                status: 'active',
            }).unwrap()
        )
        t.clock.setLocal('2026-12-23', '09:00')
        const today = (
            await t.app.today.execute({ cameraAvailable: false })
        ).unwrap()
        expect(today.items.map((i) => i.name)).toEqual(['스쿼트'])
        expect(today.painPaused).toEqual([])
    })
})
