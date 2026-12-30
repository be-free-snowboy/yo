import { describe, expect, it } from 'vitest'
import { createTestApplication } from '../testing'
import { day, seed, trained } from './fixtures'

describe('editing an exercise’s scheduled weekdays', () => {
    it('applies several toggles together and retains an editor after clearing every weekday', async () => {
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
        const target = { planId: plan.id, exerciseId: plank.exerciseId }
        const save = t.app.workout.setExerciseWeekdays.bind(t.app.workout)

        expect(
            (
                await save({
                    ...target,
                    changes: [
                        { day: 'mon', selected: false },
                        { day: 'tue', selected: true },
                        { day: 'sun', selected: true },
                    ],
                })
            ).ok
        ).toBe(true)
        const updated = await t.repos.plans.get(plan.id)
        expect(updated?.days.mon).toEqual([stepUp.id])
        expect(updated?.days.wed).toEqual([plank.id, stepUp.id])
        expect(updated?.days.tue).toEqual([plank.id])
        expect(updated?.days.sun).toEqual([plank.id])

        expect(
            (
                await save({
                    ...target,
                    changes: [
                        { day: 'tue', selected: false },
                        { day: 'wed', selected: false },
                        { day: 'sun', selected: false },
                    ],
                })
            ).ok
        ).toBe(true)
        const schedule = (await t.app.exercises.execute())
            .unwrap()
            .find((entry) => entry.exercise.id === plank.exerciseId)?.schedule
        expect(schedule?.dates).toEqual([])
        expect(schedule?.planId).toBe(plan.id)
        expect(schedule?.editableDays).toHaveLength(7)
        const newGoal = (
            await t.app.editGoal.execute({
                exerciseId: plank.exerciseId,
                sets: 3,
                effectiveFrom: day('2026-12-25'),
            })
        ).unwrap()
        expect(
            (
                await save({
                    ...target,
                    changes: [{ day: 'fri', selected: true }],
                })
            ).ok
        ).toBe(true)
        expect((await t.repos.plans.get(plan.id))?.days.fri).toEqual([
            newGoal.id,
        ])
        t.clock.setLocal('2026-12-25', '09:00')
        const today = (
            await t.app.today.execute({ cameraAvailable: false })
        ).unwrap()
        expect(today.items.map((item) => item.exerciseId)).toEqual([
            plank.exerciseId,
        ])
    })

    it('locks past and started workouts and rejects the entire batch if a date became locked', async () => {
        const t = createTestApplication()
        const {
            plan,
            pieces: [plank],
        } = await seed(t.repos, [{ key: 'plank', sets: 1 }], {
            date: '2026-12-18',
            days: ['wed', 'fri'],
        })
        if (!plank) throw new Error('Expected exercise')
        const scheduleBefore = (await t.app.exercises.execute()).unwrap()[0]
            ?.schedule
        expect(scheduleBefore?.editableDays).not.toContain('wed')
        expect(scheduleBefore?.editableDays).toContain('fri')
        const started = t.app.workout.start({ cameraAvailable: false })
        const save = t.app.workout.setExerciseWeekdays({
            planId: plan.id,
            exerciseId: plank.exerciseId,
            changes: [
                { day: 'sat', selected: true },
                { day: 'fri', selected: false },
            ],
        })
        expect((await started).ok).toBe(true)
        expect(await save).toMatchObject({
            ok: false,
            error: { code: 'plan.weekdays_unavailable' },
        })
        expect((await t.repos.plans.get(plan.id))?.days).toEqual(plan.days)
        const scheduleAfter = (await t.app.exercises.execute()).unwrap()[0]
            ?.schedule
        expect(scheduleAfter?.editableDays).not.toContain('fri')
    })
})

describe('adding an exercise for today before the next plan', () => {
    it('stores a reversible choice for the current date only', async () => {
        const t = createTestApplication()
        t.clock.setLocal('2026-12-20', '18:00')
        const {
            plan,
            exercises: [plank],
        } = await seed(t.repos, [{ key: 'plank', sets: 1 }], {
            date: '2026-12-21',
            days: ['wed', 'sun'],
        })
        if (!plank) throw new Error('Expected exercise')
        const input = {
            date: t.clock.today(),
            exerciseId: plank.id,
            selected: true,
        }
        const today = async () =>
            (await t.app.today.execute({ cameraAvailable: false })).unwrap()

        ;(await t.app.workout.setTodayExercise(input)).unwrap()
        ;(await t.app.workout.setTodayExercise(input)).unwrap()
        expect((await today()).items.map((item) => item.exerciseId)).toEqual([
            plank.id,
        ])
        expect(
            (
                await t.app.minimumSession.execute({ cameraAvailable: false })
            ).unwrap().items
        ).toHaveLength(1)

        ;(
            await t.app.workout.setTodayExercise({ ...input, selected: false })
        ).unwrap()
        expect((await today()).items).toEqual([])
        ;(await t.app.workout.setTodayExercise(input)).unwrap()

        t.clock.setLocal('2026-12-21', '08:00')
        expect((await today()).items).toEqual([])
        expect(await t.app.workout.setTodayExercise(input)).toMatchObject({
            ok: false,
            error: { code: 'plan.today_unavailable' },
        })
        expect((await t.repos.plans.get(plan.id))?.days).toEqual(plan.days)
    })

    it('holds back an added exercise after a recent red light even without a plan covering today', async () => {
        const t = createTestApplication()
        t.clock.setLocal('2026-12-20', '18:00')
        const {
            pieces: [plank],
        } = await seed(t.repos, [{ key: 'plank', sets: 1 }], {
            date: '2026-12-21',
            days: ['mon'],
        })
        if (!plank) throw new Error('Expected goal')
        await trained(t.repos, ['2026-12-19'], [plank], { light: 'red' })
        ;(
            await t.app.workout.setTodayExercise({
                date: t.clock.today(),
                exerciseId: plank.exerciseId,
                selected: true,
            })
        ).unwrap()
        const today = (
            await t.app.today.execute({ cameraAvailable: false })
        ).unwrap()
        expect(today.items).toEqual([])
        expect(today.painPaused.map((item) => item.exerciseId)).toEqual([
            plank.exerciseId,
        ])
        expect((await t.app.workout.start({ cameraAvailable: false })).ok).toBe(
            false
        )
    })
})
