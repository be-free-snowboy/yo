import { StepUp, SyntheticPoseStream } from '@yo/motion/testing'
import { describe, expect, it } from 'vitest'
import { createTestApplication, type TestApplication } from '../testing'
import { WorkoutSessionService } from '../workout/workout-session'
import { seed } from './fixtures'

/** A second process: same storage and devices, fresh memory (app restart). */
function restartedService(t: TestApplication) {
    return new WorkoutSessionService(
        {
            repos: t.repos,
            uow: t.uow,
            clock: t.clock,
            ids: t.ids,
            audio: t.audio,
            notifications: t.notifications,
            liveActivity: t.liveActivity,
            keepAwake: t.keepAwake,
            pose: t.pose,
        },
        { prepareMs: 3000 }
    )
}

/**
 * Final trial, F5: the run screen's choices for this workout — voice off, counting
 * camera sets by taps — were kept only in memory. After the OS killed the app, the
 * resumed workout talked again and asked for the camera again.
 */
describe('final trial — workout choices outlive a kill', () => {
    it('voice off stays off after resumeUnfinished', async () => {
        const t = createTestApplication()
        await seed(t.repos, [
            { key: 'plank', sets: 3, seconds: 30, restSec: 20 },
        ])
        await t.app.workout.start({ cameraAvailable: false })
        expect((await t.app.workout.setVoice(false)).unwrap().voice).toBe(false)
        t.clock.advance(5_000)
        await t.app.workout.tick()
        const scheduledBefore = t.audio.scheduled.length

        t.clock.advance(5_000)
        const resumed = (await restartedService(t).resumeUnfinished()).unwrap()
        expect(resumed?.voice).toBe(false)
        expect(t.audio.scheduled.length).toBe(scheduledBefore)
    })

    it('counting by taps stays chosen after resumeUnfinished', async () => {
        const t = createTestApplication()
        await seed(t.repos, [{ key: 'step-up', sets: 2, reps: 4 }])
        const t0 = t.clock.now()
        await t.app.workout.start({ cameraAvailable: true })
        const frames = new SyntheticPoseStream(new StepUp(0.2), { seed: 11 })
            .still(2500)
            .frames(t0)
        for (const frame of frames) {
            t.clock.set(frame.timestampMs)
            t.pose.emit([frame])
        }
        expect((await t.app.workout.countByHand()).unwrap().tapCounting).toBe(
            true
        )

        t.clock.advance(1_000)
        const resumed = (await restartedService(t).resumeUnfinished()).unwrap()
        expect(resumed).toMatchObject({ mode: 'camera', tapCounting: true })
        expect(t.pose.running).toBe(false)
    })
})
