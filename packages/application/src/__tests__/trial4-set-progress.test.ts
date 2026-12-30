import { StepUp, SyntheticPoseStream } from '@yo/motion/testing'
import { describe, expect, it } from 'vitest'
import { SettingKeys } from '../shared/setting-keys'
import { createTestApplication, type TestApplication } from '../testing'
import { WorkoutSessionService } from '../workout/workout-session'
import { seed } from './fixtures'

/** The same storage, a new process: what the app does after being killed. */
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

const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

async function sessionOfToday(t: TestApplication) {
    return (await t.repos.sessions.between(t.clock.today(), t.clock.today()))[0]
}

describe('trial #4 — a kill while a set is paused keeps its reps (A1)', () => {
    it('camera: 4 reps, pause, kill → set 1 logged with 4, workout still paused', async () => {
        const t = createTestApplication()
        await seed(t.repos, [
            { key: 'step-up', sets: 2, reps: 10, restSec: 30 },
        ])
        const t0 = t.clock.now()
        await t.app.workout.start({ cameraAvailable: true })
        const frames = new SyntheticPoseStream(new StepUp(0.2), { seed: 11 })
            .still(2500)
            .reps(4, 2000)
            .still(500)
            .frames(t0)
        t.clock.set(frames.at(-1)!.timestampMs)
        t.pose.emit(frames)
        await flush()
        expect(t.app.workout.view()?.count).toBe(4)
        t.clock.advance(1000)
        const pausedAt = t.clock.now()
        await t.app.workout.pause()

        // The process dies while paused; the user comes back a minute later.
        t.clock.advance(60_000)
        const restarted = restartedService(t)
        const view = (await restarted.resumeUnfinished()).unwrap()
        const stored = (await t.repos.sessions.unfinished())!
        expect(stored.setLogs).toHaveLength(1)
        expect(stored.setLogs[0]).toMatchObject({
            setIndex: 0,
            achieved: 4,
            countedBy: 'camera',
            endedAt: pausedAt,
        })
        expect(view?.phase).toBe('paused')
        expect(await t.repos.settings.get(SettingKeys.setProgress)).toBe(
            undefined
        )
        // Resuming continues with the rest before set 2.
        expect((await restarted.resume()).unwrap().phase).toBe('rest')

        // A second kill replays the same journal to the same state.
        const again = restartedService(t)
        expect((await again.resumeUnfinished()).unwrap()?.phase).toBe('rest')
        expect((await t.repos.sessions.unfinished())!.setLogs).toHaveLength(1)
    })

    it('manual: 3 taps, pause, kill → the only set is logged with 3', async () => {
        const t = createTestApplication()
        await seed(t.repos, [
            { key: 'step-up', sets: 1, reps: 10, restSec: 30 },
        ])
        await t.app.workout.start({ cameraAvailable: false })
        t.clock.advance(3000)
        await t.app.workout.tick()
        for (let i = 0; i < 3; i++) await t.app.workout.tap()
        await flush()
        t.clock.advance(1000)
        await t.app.workout.pause()
        t.clock.advance(60_000)
        const view = (await restartedService(t).resumeUnfinished()).unwrap()
        expect(view?.phase).toBe('finished')
        expect((await sessionOfToday(t))?.setLogs[0]).toMatchObject({
            achieved: 3,
            countedBy: 'manual',
        })
    })
})

describe('trial #4 — a rep taken back is not logged after a kill (B1)', () => {
    it('tap, −1, kill → the set goes on at zero', async () => {
        const t = createTestApplication()
        await seed(t.repos, [
            { key: 'step-up', sets: 1, reps: 10, restSec: 30 },
        ])
        await t.app.workout.start({ cameraAvailable: false })
        t.clock.advance(3000)
        await t.app.workout.tick()
        await t.app.workout.tap()
        await flush()
        expect((await t.app.workout.adjust(-1)).unwrap().count).toBe(0)
        await flush()
        expect(await t.repos.settings.get(SettingKeys.setProgress)).toBe(
            undefined
        )
        t.clock.advance(10_000)
        const view = (await restartedService(t).resumeUnfinished()).unwrap()
        expect(view?.phase).toBe('work')
        expect((await sessionOfToday(t))?.setLogs).toEqual([])
    })
})
