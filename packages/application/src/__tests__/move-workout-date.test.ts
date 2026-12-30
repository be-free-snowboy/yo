import { describe, expect, it } from 'vitest'
import { WeekPlan } from '@yo/domain'
import { createTestApplication } from '../testing'
import { day, seed } from './fixtures'

describe('moving a confirmed workout', () => {
    it('moves only the chosen exercise, including to a day with other exercises', async () => {
        const t = createTestApplication()
        t.clock.setLocal('2026-12-20', '18:00')
        const {
            plan,
            pieces: [plank, stepUp],
        } = await seed(
            t.repos,
            [
                { key: 'plank', sets: 2, seconds: 30 },
                { key: 'step-up', sets: 1, seconds: 20 },
            ],
            { date: '2026-12-21', days: ['mon', 'wed'] }
        )
        if (!plank || !stepUp) throw new Error('Expected two exercises')
        const revised = (
            await t.app.editGoal.execute({
                exerciseId: plank.exerciseId,
                sets: 3,
                effectiveFrom: day('2026-12-23'),
            })
        ).unwrap()
        await t.repos.plans.save(
            WeekPlan.create({
                ...plan.toProps(),
                days: {
                    ...plan.days,
                    wed: [revised.id, stepUp.id],
                    thu: [stepUp.id],
                },
            }).unwrap()
        )

        const options = (
            await t.app.workoutMoveOptions.execute(plan.id, plank.exerciseId)
        ).unwrap()
        expect(options.fromDates.map(String)).toEqual([
            '2026-12-21',
            '2026-12-23',
        ])
        expect(options.toDates.map(String)).toContain('2026-12-24')
        expect(options.toDates.map(String)).not.toContain('2026-12-23')
        const move = {
            planId: plan.id,
            exerciseId: plank.exerciseId,
            from: day('2026-12-21'),
        }
        expect(
            (
                await t.app.workout.moveWorkoutDate({
                    ...move,
                    to: day('2026-12-23'),
                })
            ).ok
        ).toBe(false)
        expect(
            (
                await t.app.workout.moveWorkoutDate({
                    ...move,
                    to: day('2026-12-24'),
                })
            ).ok
        ).toBe(true)

        const changed = await t.repos.plans.get(plan.id)
        expect(changed?.days.mon).toEqual([stepUp.id])
        expect(changed?.days.wed).toEqual([revised.id, stepUp.id])
        expect(changed?.days.thu).toEqual([stepUp.id, plank.id])
        const list = (await t.app.exercises.execute()).unwrap()
        expect(
            list
                .find((row) => row.exercise.id === plank.exerciseId)
                ?.schedule?.dates.map(String)
        ).toEqual(['2026-12-23', '2026-12-24'])
        t.clock.setLocal('2026-12-21', '09:00')
        expect(
            (await t.app.today.execute({ cameraAvailable: false }))
                .unwrap()
                .items.map((item) => item.exerciseId)
        ).toEqual([stepUp.exerciseId])
    })

    it('moves the existing workout to a free date and updates the next workout', async () => {
        const t = createTestApplication()
        t.clock.setLocal('2026-12-20', '18:00')
        const { plan } = await seed(t.repos, [{ key: 'plank', sets: 2 }], {
            date: '2026-12-21',
            days: ['mon', 'tue', 'wed'],
        })
        const options = (
            await t.app.workoutMoveOptions.execute(plan.id)
        ).unwrap()
        expect(options.fromDates.map(String)).toEqual([
            '2026-12-21',
            '2026-12-22',
            '2026-12-23',
        ])
        expect(options.toDates.map(String)).toEqual([
            '2026-12-24',
            '2026-12-25',
            '2026-12-26',
            '2026-12-27',
        ])

        ;(
            await t.app.workout.moveWorkoutDate({
                planId: plan.id,
                from: day('2026-12-21'),
                to: day('2026-12-24'),
            })
        ).unwrap()

        const changed = (await t.repos.plans.get(plan.id))!
        expect(changed.plannedDays()).toEqual(['tue', 'wed', 'thu'])
        expect(changed.setPiecesOn('thu')).toEqual(plan.setPiecesOn('mon'))
        expect(changed.setPiecesOn('tue')).toEqual(plan.setPiecesOn('tue'))
        const today = (
            await t.app.today.execute({ cameraAvailable: false })
        ).unwrap()
        expect(today.schedule?.nextWorkoutDate?.toString()).toBe('2026-12-22')
    })

    it('keeps the saved plan when a move would rewrite a past day or use a full or out-of-week date', async () => {
        const t = createTestApplication()
        const { plan } = await seed(t.repos, [{ key: 'plank', sets: 1 }], {
            date: '2026-12-18',
            days: ['wed', 'fri', 'sat'],
        })
        for (const [from, to] of [
            ['2026-12-16', '2026-12-20'],
            ['2026-12-18', '2026-12-19'],
            ['2026-12-18', '2026-12-21'],
        ] as const) {
            expect(
                (
                    await t.app.workout.moveWorkoutDate({
                        planId: plan.id,
                        from: day(from),
                        to: day(to),
                    })
                ).ok
            ).toBe(false)
        }
        expect((await t.repos.plans.get(plan.id))?.days).toEqual(plan.days)
    })

    it('rechecks an open editor when the source workout starts before the move is saved', async () => {
        const t = createTestApplication()
        const { plan } = await seed(t.repos, [{ key: 'plank', sets: 1 }])
        const start = t.app.workout.start({ cameraAvailable: false })
        const move = t.app.workout.moveWorkoutDate({
            planId: plan.id,
            from: day('2026-12-18'),
            to: day('2026-12-19'),
        })
        expect((await start).ok).toBe(true)
        expect((await move).ok).toBe(false)
        expect((await t.repos.plans.get(plan.id))?.days).toEqual(plan.days)
    })
})
