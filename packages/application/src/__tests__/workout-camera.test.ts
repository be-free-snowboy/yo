import { StepUp, SyntheticPoseStream } from '@yo/motion/testing'
import { describe, expect, it } from 'vitest'
import { createTestApplication } from '../testing'
import { KEEP_AWAKE_TAG } from '../workout/workout-session'
import { seed } from './fixtures'

const stepUps = (count: number, startMs: number, tail = 8000) =>
    new SyntheticPoseStream(new StepUp(0.2), { seed: 11 })
        .still(2500)
        .reps(count, 2000)
        .still(tail)
        .frames(startMs)

describe('WorkoutSessionService — camera sets (P1: never touched)', () => {
    it('counts reps from the camera, stops at the target and logs a camera set', async () => {
        const t = createTestApplication()
        await seed(t.repos, [{ key: 'step-up', sets: 1, reps: 5 }])
        const t0 = t.clock.now()
        const view = (
            await t.app.workout.start({ cameraAvailable: true })
        ).unwrap()
        // Camera sets start from the ready pose: no countdown phase.
        expect(view.phase).toBe('work')
        expect(view.mode).toBe('camera')
        expect(view.count).toBe(0)
        expect(t.pose.running).toBe(true)
        expect(t.keepAwake.active.has(KEEP_AWAKE_TAG)).toBe(true)

        const frames = stepUps(5, t0)
        t.clock.set(frames.at(-1)!.timestampMs)
        t.pose.emit(frames)
        const done = (await t.app.workout.tick()).unwrap()
        expect(done.phase).toBe('finished')
        const session = (
            await t.repos.sessions.between(t.clock.today(), t.clock.today())
        )[0]
        expect(session?.setLogs[0]).toMatchObject({
            achieved: 5,
            countedBy: 'camera',
            corrections: 0,
        })
        expect(session?.setLogs[0]?.avgHz).toBeGreaterThan(10)
        expect(
            t.audio.played.filter((c) => c.key === 'rep').map((c) => c.text)
        ).toContain('다섯')
        expect(t.pose.running).toBe(false)
        expect(t.keepAwake.active.size).toBe(0)
    })

    it('"완료" with a typed number records the difference as corrections', async () => {
        const t = createTestApplication()
        await seed(t.repos, [{ key: 'step-up', sets: 1, reps: 10 }])
        const t0 = t.clock.now()
        await t.app.workout.start({ cameraAvailable: true })
        const frames = stepUps(4, t0, 1000)
        t.clock.set(frames.at(-1)!.timestampMs)
        t.pose.emit(frames)
        const counted = (await t.app.workout.tick()).unwrap()
        expect(counted.count).toBe(4)
        expect(counted.tracking).toBeDefined()
        expect((await t.app.workout.adjust(1)).unwrap().count).toBe(5)
        await t.app.workout.completeSet({ achieved: 6 })
        const log = (
            await t.repos.sessions.between(t.clock.today(), t.clock.today())
        )[0]?.setLogs[0]
        expect(log).toMatchObject({
            achieved: 6,
            countedBy: 'camera',
            corrections: 2,
        })
    })

    it('the opening pair (trial #5, M8): the first rep waits for the second, then the count goes 0 → 2 and both are spoken', async () => {
        const t = createTestApplication()
        await seed(t.repos, [{ key: 'step-up', sets: 1, reps: 10 }])
        const t0 = t.clock.now()
        await t.app.workout.start({ cameraAvailable: true })
        const frames = stepUps(2, t0, 1000)
        const spoken = () =>
            t.audio.played.filter((c) => c.key === 'rep').map((c) => c.text)
        // Up to just after the first rep: nothing is counted or spoken yet.
        const firstDone = t0 + 5000
        t.clock.set(firstDone)
        t.pose.emit(frames.filter((f) => f.timestampMs <= firstDone))
        expect((await t.app.workout.tick()).unwrap().count).toBe(0)
        expect(spoken()).toEqual([])
        // The second rep confirms the first: both count at once.
        t.clock.set(frames.at(-1)!.timestampMs)
        t.pose.emit(frames.filter((f) => f.timestampMs > firstDone))
        expect((await t.app.workout.tick()).unwrap().count).toBe(2)
        expect(spoken()).toEqual(['하나', '둘'])
    })

    it('falls back to tap counting when the camera stops delivering frames (10 Hz gate)', async () => {
        const t = createTestApplication()
        await seed(t.repos, [{ key: 'step-up', sets: 1, reps: 3 }])
        await t.app.workout.start({ cameraAvailable: true })
        // Starting the camera takes time: that alone is not slowness.
        for (let i = 0; i < 10; i++) {
            t.clock.advance(1000)
            await t.app.workout.tick()
        }
        expect(t.app.workout.view()?.rateLevel).toBe('normal')
        for (let i = 0; i < 3; i++) {
            t.clock.advance(1000)
            await t.app.workout.tick()
        }
        const view = t.app.workout.view()!
        expect(view.rateLevel).toBe('fallback')
        expect(view.tapCounting).toBe(true)
        expect(t.audio.played.map((c) => c.key)).toContain('cameraFallback')
        await t.app.workout.tap()
        await t.app.workout.tap()
        await t.app.workout.tap()
        const done = (await t.app.workout.tick()).unwrap()
        expect(done.phase).toBe('finished')
        const log = (
            await t.repos.sessions.between(t.clock.today(), t.clock.today())
        )[0]?.setLogs[0]
        expect(log).toMatchObject({ achieved: 3, countedBy: 'manual' })
    })

    it('learns an exercise it has not seen in its first set, without a separate trial', async () => {
        const t = createTestApplication()
        await seed(t.repos, [
            { key: 'step-up', sets: 1, reps: 6, template: 'starter' },
        ])
        const start = (
            await t.app.workout.start({ cameraAvailable: true })
        ).unwrap()
        expect(start.mode).toBe('camera')
        expect(t.pose.running).toBe(true)
        const frames = stepUps(6, t.clock.now())
        t.clock.set(frames.at(-1)!.timestampMs)
        t.pose.emit(frames)
        await new Promise((resolve) => setTimeout(resolve, 0))
        const log = (
            await t.repos.sessions.between(t.clock.today(), t.clock.today())
        )[0]?.setLogs[0]
        expect(log).toMatchObject({ achieved: 6, countedBy: 'camera' })
        const learned = (await t.app.today.execute({ cameraAvailable: true }))
            .unwrap()
            .items.find((i) => i.exerciseId === 'ex.step-up')
        expect(learned?.needsTrial).toBe(false)
    })

    it('without a camera a new exercise is counted by hand', async () => {
        const t = createTestApplication()
        await seed(t.repos, [
            { key: 'step-up', sets: 1, reps: 3, template: 'starter' },
        ])
        const start = (
            await t.app.workout.start({ cameraAvailable: false })
        ).unwrap()
        expect(start.mode).toBe('manual')
        await t.app.workout.skip()
        expect((await t.app.workout.tap()).unwrap().count).toBe(1)
        expect((await t.app.workout.adjust(-1)).unwrap().count).toBe(0)
        await t.app.workout.tap()
        await t.app.workout.tap()
        const done = (await t.app.workout.tap()).unwrap()
        expect(done.phase).toBe('finished')
        const log = (
            await t.repos.sessions.between(t.clock.today(), t.clock.today())
        )[0]?.setLogs[0]
        expect(log).toMatchObject({
            achieved: 3,
            countedBy: 'manual',
            corrections: 1,
        })
    })

    it('a manual set can be completed short of the target', async () => {
        const t = createTestApplication()
        await seed(t.repos, [{ key: 'step-up', sets: 2, reps: 8, restSec: 10 }])
        const view = (
            await t.app.workout.start({ cameraAvailable: false })
        ).unwrap()
        expect(view.mode).toBe('manual')
        await t.app.workout.skip()
        await t.app.workout.tap()
        const rest = (await t.app.workout.completeSet()).unwrap()
        expect(rest.phase).toBe('rest')
        const log = (
            await t.repos.sessions.between(t.clock.today(), t.clock.today())
        )[0]?.setLogs[0]
        expect(log).toMatchObject({ achieved: 1, target: 8 })
    })
})
