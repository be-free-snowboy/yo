import { StepUp, SyntheticPoseStream } from '@yo/motion/testing'
import { describe, expect, it } from 'vitest'
import { SettingKeys } from '../shared/setting-keys'
import { createTestApplication, type TestApplication } from '../testing'
import { SetProgresses } from '../workout/set-progress'
import { WorkoutSessionService } from '../workout/workout-session'
import { seed } from './fixtures'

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

describe('a kill in the middle of a set keeps its reps', () => {
    it('camera: the reps already counted are logged on restart', async () => {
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
        const saved = SetProgresses.parse(
            await t.repos.settings.get(SettingKeys.setProgress)
        )
        expect(saved?.achieved).toBe(4)

        // The process dies; the user opens the app a minute later.
        t.clock.set(frames.at(-1)!.timestampMs + 60_000)
        const restarted = restartedService(t)
        const view = (await restarted.resumeUnfinished()).unwrap()
        const stored = (await t.repos.sessions.unfinished())!
        expect(stored.setLogs[0]).toMatchObject({
            setIndex: 0,
            achieved: 4,
            countedBy: 'camera',
        })
        expect(stored.setLogs[0]?.endedAt).toBe(saved?.at)
        // The rest that began then is over too: set 2 is under way.
        expect(view?.phase).toBe('work')
        expect(await t.repos.settings.get(SettingKeys.setProgress)).toBe(
            undefined
        )
    })

    it('manual: taps survive a kill as well', async () => {
        const t = createTestApplication()
        await seed(t.repos, [
            { key: 'step-up', sets: 1, reps: 10, restSec: 30 },
        ])
        await t.app.workout.start({ cameraAvailable: false })
        t.clock.set(t.clock.now() + 3_000) // past the 3 s countdown
        await t.app.workout.tick()
        for (let i = 0; i < 3; i++)
            expect((await t.app.workout.tap()).unwrap().count).toBe(i + 1)
        await flush()
        t.clock.set(t.clock.now() + 5_000)
        const restarted = restartedService(t)
        const view = (await restarted.resumeUnfinished()).unwrap()
        expect(view?.phase).toBe('finished')
        const session = (
            await t.repos.sessions.between(t.clock.today(), t.clock.today())
        )[0]
        expect(session?.setLogs[0]).toMatchObject({
            achieved: 3,
            countedBy: 'manual',
        })
    })

    it('progress of another session or set is ignored', () => {
        expect(SetProgresses.parse('{')).toBeUndefined()
        expect(
            SetProgresses.parse(
                JSON.stringify({
                    version: 1,
                    sessionId: 's',
                    cursor: { item: 0, set: 0 },
                    achieved: -1,
                    corrections: 0,
                    countedBy: 'camera',
                    at: 1,
                })
            )
        ).toBeUndefined()
    })
})
