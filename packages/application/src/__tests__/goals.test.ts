import { describe, expect, it } from 'vitest'
import { asId } from '@yo/domain'
import { createTestApplication } from '../testing'
import { calibratedTemplate, day, library, seed } from './fixtures'

describe('EditGoal (invariant 4: versions, never overwrites)', () => {
    it('appends a user version from today; the old one stays readable', async () => {
        const t = createTestApplication()
        const { pieces } = await seed(t.repos, [
            { key: 'plank', sets: 2, seconds: 30 },
        ])
        const edited = (
            await t.app.editGoal.execute({
                exerciseId: asId('ex.plank'),
                target: { type: 'time', seconds: 45 },
            })
        ).unwrap()
        expect(edited).toMatchObject({
            source: 'user',
            revision: 2,
            supersedes: pieces[0]!.id,
            sets: 2,
            target: { type: 'time', seconds: 45 },
        })
        expect(edited.validFrom.equals(t.clock.today())).toBe(true)
        const history = await t.repos.setPieces.historyFor(asId('ex.plank'))
        expect(history.all()).toHaveLength(2)
        // The edit applies at once to today's workout.
        const today = (
            await t.app.today.execute({ cameraAvailable: false })
        ).unwrap()
        expect(today.items[0]?.target).toEqual({ type: 'time', seconds: 45 })
    })

    it('an edit for next week (during the review) starts then', async () => {
        const t = createTestApplication()
        await seed(t.repos, [{ key: 'plank', sets: 2, seconds: 30 }])
        const nextWeek = day('2026-12-21')
        const edited = (
            await t.app.editGoal.execute({
                exerciseId: asId('ex.plank'),
                sets: 3,
                restSec: 40,
                effectiveFrom: nextWeek,
                reason: '다음 주는 세 세트',
            })
        ).unwrap()
        expect(edited.validFrom.toString()).toBe('2026-12-21')
        expect(edited.reason).toBe('다음 주는 세 세트')
        const today = (
            await t.app.today.execute({ cameraAvailable: false })
        ).unwrap()
        expect(today.items[0]?.sets).toBe(2)
    })

    it('refuses reps without a motion template (invariant 3), the past, no-ops and unknown exercises', async () => {
        const t = createTestApplication()
        await seed(t.repos, [{ key: 'plank', sets: 2, seconds: 30 }])
        const reps = await t.app.editGoal.execute({
            exerciseId: asId('ex.plank'),
            target: { type: 'reps', reps: 10 },
        })
        expect(!reps.ok && reps.error.code).toBe('set_piece.reps_need_template')
        const past = await t.app.editGoal.execute({
            exerciseId: asId('ex.plank'),
            sets: 3,
            effectiveFrom: day('2026-12-01'),
        })
        expect(!past.ok && past.error.code).toBe('goal.past')
        const same = await t.app.editGoal.execute({
            exerciseId: asId('ex.plank'),
            sets: 2,
        })
        expect(!same.ok && same.error.code).toBe('goal.unchanged')
        const unknown = await t.app.editGoal.execute({
            exerciseId: asId('ex.nope'),
            sets: 2,
        })
        expect(!unknown.ok && unknown.error.code).toBe('app.exercise_not_found')
        const exercise = library.instantiate('wall-sit').unwrap()
        await t.repos.exercises.save(exercise)
        const none = await t.app.editGoal.execute({
            exerciseId: exercise.id,
            sets: 2,
        })
        expect(!none.ok && none.error.code).toBe('goal.none')
        expect(
            (await t.repos.setPieces.historyFor(asId('ex.plank'))).all()
        ).toHaveLength(1)
    })
})

describe('RemoveMotionTemplate (invariant 3 after a template is removed)', () => {
    it('turns the exercise back to the timer and converts every reps goal in effect', async () => {
        const t = createTestApplication()
        await seed(t.repos, [{ key: 'step-up', sets: 3, reps: 15 }])
        // An accepted plan for next week already holds a reps version.
        await t.app.editGoal.execute({
            exerciseId: asId('ex.step-up'),
            target: { type: 'reps', reps: 17 },
            effectiveFrom: day('2026-12-21'),
        })
        const r = (
            await t.app.removeMotionTemplate.execute({
                exerciseId: asId('ex.step-up'),
            })
        ).unwrap()
        expect(r.exercise.kind).toBe('timer')
        expect(
            r.converted.map((p) => [p.validFrom.toString(), p.target])
        ).toEqual([
            ['2026-12-18', { type: 'time', seconds: 45 }],
            ['2026-12-21', { type: 'time', seconds: 50 }],
        ])
        const history = await t.repos.setPieces.historyFor(asId('ex.step-up'))
        expect(history.currentAt(day('2026-12-18'))?.target.type).toBe('time')
        expect(history.currentAt(day('2026-12-22'))?.target.type).toBe('time')
        expect(history.all()).toHaveLength(4)
        // Today's workout runs it on the timer.
        const today = (
            await t.app.today.execute({ cameraAvailable: true })
        ).unwrap()
        expect(today.items[0]).toMatchObject({
            mode: 'timer',
            target: { type: 'time', seconds: 45 },
        })
        const again = await t.app.removeMotionTemplate.execute({
            exerciseId: asId('ex.step-up'),
        })
        expect(!again.ok && again.error.code).toBe('goal.no_template')
        expect(
            (
                await t.app.removeMotionTemplate.execute({
                    exerciseId: asId('ex.x'),
                })
            ).ok
        ).toBe(false)
    })

    it('a saved template on an exercise without goals creates its first reps goal', async () => {
        const t = createTestApplication()
        await seed(t.repos, [])
        const exercise = library.instantiate('squat').unwrap()
        await t.repos.exercises.save(exercise)
        const draft = calibratedTemplate(exercise)
        const saved = (
            await t.app.saveMotionTemplate.execute({
                exerciseId: exercise.id,
                draft: { ...draft.toProps() },
                repsGoal: { reps: 8, sets: 3 },
            })
        ).unwrap()
        expect(saved.goal).toMatchObject({
            revision: 1,
            sets: 3,
            target: { type: 'reps', reps: 8 },
        })
        // The draft's own id and version never leak into the stored template.
        expect(saved.template.version).toBe(1)
        expect(saved.template.id).not.toBe(draft.id)
    })
})
