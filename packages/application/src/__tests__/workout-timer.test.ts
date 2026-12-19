import { PHASE_END_ID_PREFIX } from '@yo/coach'
import { beforeEach, describe, expect, it } from 'vitest'
import { SettingKeys } from '../shared/setting-keys'
import { createTestApplication, type TestApplication } from '../testing'
import { WorkoutJournals } from '../workout/workout-journal'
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

const PLANK_THEN_BIRD_DOG = [
    { key: 'plank', sets: 2, seconds: 30, restSec: 20 },
    { key: 'bird-dog', sets: 1, seconds: 20, restSec: 20 },
] as const

describe('WorkoutSessionService — timer workout (spec "운동 실행")', () => {
    let t: TestApplication
    let t0: number
    beforeEach(async () => {
        t = createTestApplication()
        await seed(t.repos, PLANK_THEN_BIRD_DOG)
        t0 = t.clock.now()
    })

    const session = async () =>
        (await t.repos.sessions.between(t.clock.today(), t.clock.today()))[0]

    it('starts with the countdown, persists the session and plans cues, alerts and the Live Activity', async () => {
        const view = (
            await t.app.workout.start({ cameraAvailable: false })
        ).unwrap()
        expect(view.phase).toBe('prepare')
        expect(view.exerciseName).toBe('플랭크')
        expect(view.plannedSets).toBe(3)
        expect(view.endsAt).toBe(t0 + 3000)
        const stored = await session()
        expect(stored?.isFinished).toBe(false)
        expect(stored?.planId).toBeDefined()
        const journal = WorkoutJournals.parse(
            await t.repos.settings.get(SettingKeys.workoutJournal)
        )
        expect(journal?.commands).toEqual([{ type: 'start', at: t0 }])
        expect(t.liveActivity.states[0]?.kind).toBe('start')
        expect(t.liveActivity.last?.endsAt).toBe(t0 + 3000)
        // The whole timed chain ahead: prepare, 3 sets and 2 rests.
        expect(
            t.notifications
                .withPrefix(PHASE_END_ID_PREFIX)
                .map((n) => n.at - t0)
        ).toEqual([3000, 33000, 53000, 83000, 103000, 123000])
        expect(t.audio.scheduled.map((c) => c.cue.key)).toContain('prepare')
        expect(t.keepAwake.active.size).toBe(0)
    })

    it('logs each timed set from the wall clock and persists after every set', async () => {
        await t.app.workout.start({ cameraAvailable: false })
        t.clock.set(t0 + 40_000)
        const resting = (await t.app.workout.tick()).unwrap()
        expect(resting.phase).toBe('rest')
        expect(resting.completedSets).toBe(1)
        const afterOne = await session()
        expect(afterOne?.setLogs).toHaveLength(1)
        expect(afterOne?.setLogs[0]).toMatchObject({
            achieved: 30,
            target: 30,
            countedBy: 'timer',
            startedAt: t0 + 3000,
            endedAt: t0 + 33_000,
        })
        expect(resting.remainingMs).toBe(13_000)
        expect(t.audio.scheduled.map((c) => c.cue.key)).toContain('countdown')
    })

    it('finishes by itself: session closed, journal removed, alerts cancelled, Live Activity ended', async () => {
        await t.app.workout.start({ cameraAvailable: false })
        t.clock.set(t0 + 200_000)
        const done = (await t.app.workout.tick()).unwrap()
        expect(done.phase).toBe('finished')
        expect(done.finished).toEqual({
            reason: 'completed',
            completedSets: 3,
            metSets: 3,
            plannedSets: 3,
        })
        const stored = await session()
        expect(stored?.isFinished).toBe(true)
        expect(stored?.endedAt).toBe(t0 + 123_000)
        expect(stored?.setLogs).toHaveLength(3)
        expect(
            await t.repos.settings.get(SettingKeys.workoutJournal)
        ).toBeUndefined()
        expect(t.notifications.withPrefix(PHASE_END_ID_PREFIX)).toEqual([])
        expect(t.liveActivity.running).toBe(false)
        expect(t.liveActivity.states.at(-1)?.state?.phase).toBe('finished')
        // The finished view stays readable until the next start.
        expect((await t.app.workout.tick()).ok).toBe(true)
    })

    it('pause stops the clock; resume shifts every deadline (invariant 6)', async () => {
        await t.app.workout.start({ cameraAvailable: false })
        t.clock.set(t0 + 10_000) // 7 s into the first plank set
        const paused = (await t.app.workout.pause()).unwrap()
        expect(paused.phase).toBe('paused')
        expect(t.notifications.withPrefix(PHASE_END_ID_PREFIX)).toEqual([])
        expect(t.liveActivity.last?.pausedRemainingMs).toBe(23_000)
        t.clock.set(t0 + 70_000)
        const resumed = (await t.app.workout.resume()).unwrap()
        expect(resumed.phase).toBe('work')
        expect(resumed.remainingMs).toBe(23_000)
        expect(t.notifications.withPrefix(PHASE_END_ID_PREFIX)[0]?.at).toBe(
            t0 + 93_000
        )
        const journal = WorkoutJournals.parse(
            await t.repos.settings.get(SettingKeys.workoutJournal)
        )
        expect(journal?.commands.map((c) => c.type)).toEqual([
            'start',
            'pause',
            'resume',
        ])
    })

    it('skip ends the countdown, a rest, or a timed set early (achieved = elapsed)', async () => {
        await t.app.workout.start({ cameraAvailable: false })
        expect((await t.app.workout.skip()).unwrap().phase).toBe('work')
        t.clock.advance(12_400)
        const rest = (await t.app.workout.skip()).unwrap()
        expect(rest.phase).toBe('rest')
        expect((await session())?.setLogs[0]?.achieved).toBe(12)
        expect((await t.app.workout.skip()).unwrap().phase).toBe('work')
    })

    it('end stops early and keeps the completed sets', async () => {
        await t.app.workout.start({ cameraAvailable: false })
        t.clock.set(t0 + 40_000)
        const ended = (await t.app.workout.end()).unwrap()
        expect(ended.finished?.reason).toBe('ended')
        expect(ended.finished?.completedSets).toBe(1)
        expect((await session())?.isFinished).toBe(true)
        expect((await t.app.workout.end()).ok).toBe(false)
    })

    it('timer sets cannot be completed by hand, and nothing is counted', async () => {
        await t.app.workout.start({ cameraAvailable: false })
        const r = await t.app.workout.completeSet()
        expect(!r.ok && r.error.code).toBe('workout.not_counting')
        expect(!(await t.app.workout.tap()).ok).toBe(true)
        expect(!(await t.app.workout.adjust(1)).ok).toBe(true)
        expect(!(await t.app.workout.completeSet({ achieved: -1 })).ok).toBe(
            true
        )
    })

    it('refuses a second start and commands before any start', async () => {
        const fresh = restartedService(t)
        expect((await fresh.tick()).ok).toBe(false)
        expect((await fresh.pause()).ok).toBe(false)
        expect(fresh.view()).toBeUndefined()
        await t.app.workout.start({ cameraAvailable: false })
        const again = await t.app.workout.start({ cameraAvailable: false })
        expect(!again.ok && again.error.code).toBe('workout.already_running')
        // Another process sees the interrupted workout and must resume or discard it.
        const other = await fresh.start({ cameraAvailable: false })
        expect(!other.ok && other.error.code).toBe('workout.unfinished_exists')
    })

    it('keeps quiet when the voice is off', async () => {
        const quiet = createTestApplication()
        await seed(quiet.repos, PLANK_THEN_BIRD_DOG, { voiceEnabled: false })
        await quiet.app.workout.start({ cameraAvailable: false })
        quiet.clock.advance(200_000)
        await quiet.app.workout.tick()
        expect(quiet.audio.scheduled).toEqual([])
        expect(quiet.audio.cancels).toBe(0)
    })

    it('notifies subscribers on every change', async () => {
        const seen: string[] = []
        const stop = t.app.workout.subscribe((c) => {
            if (c.type === 'view') seen.push(c.view.phase)
        })
        await t.app.workout.start({ cameraAvailable: false })
        t.clock.set(t0 + 40_000)
        await t.app.workout.tick()
        stop()
        await t.app.workout.pause()
        expect(seen).toEqual(['prepare', 'rest'])
    })
})

describe('WorkoutSessionService — app killed and restarted (wall-clock catch-up)', () => {
    let t: TestApplication
    let t0: number
    beforeEach(async () => {
        t = createTestApplication()
        await seed(t.repos, PLANK_THEN_BIRD_DOG)
        t0 = t.clock.now()
    })

    it('replays the journal and logs the sets that elapsed while the app was dead', async () => {
        await t.app.workout.start({ cameraAvailable: false })
        t.clock.set(t0 + 40_000)
        await t.app.workout.tick() // set 1 stored
        // The process dies here; 60 s later the user opens the app again.
        t.clock.set(t0 + 100_000)
        const restarted = restartedService(t)
        const view = (await restarted.resumeUnfinished()).unwrap()
        expect(view?.phase).toBe('rest')
        expect(view?.remainingMs).toBe(3_000)
        expect(view?.completedSets).toBe(2)
        const stored = (await t.repos.sessions.unfinished())!
        expect(stored.setLogs.map((l) => [l.setIndex, l.endedAt - t0])).toEqual(
            [
                [0, 33_000],
                [1, 83_000],
            ]
        )
        // Cues and alerts resume too.
        expect(t.notifications.withPrefix(PHASE_END_ID_PREFIX)[0]?.at).toBe(
            t0 + 103_000
        )
        expect(t.liveActivity.last?.endsAt).toBe(t0 + 103_000)
        // Calling again returns the running workout.
        expect((await restarted.resumeUnfinished()).unwrap()?.phase).toBe(
            'rest'
        )
        t.clock.set(t0 + 130_000)
        expect((await restarted.tick()).unwrap().finished?.completedSets).toBe(
            3
        )
    })

    it('a workout that ended while the app was dead is closed with every set', async () => {
        await t.app.workout.start({ cameraAvailable: false })
        t.clock.set(t0 + 600_000)
        const view = (await restartedService(t).resumeUnfinished()).unwrap()
        expect(view?.phase).toBe('finished')
        const stored = (
            await t.repos.sessions.between(t.clock.today(), t.clock.today())
        )[0]
        expect(stored?.setLogs).toHaveLength(3)
        expect(stored?.isFinished).toBe(true)
    })

    it('stays paused across a restart', async () => {
        await t.app.workout.start({ cameraAvailable: false })
        t.clock.set(t0 + 10_000)
        await t.app.workout.pause()
        t.clock.set(t0 + 900_000)
        const restarted = restartedService(t)
        const view = (await restarted.resumeUnfinished()).unwrap()
        expect(view?.phase).toBe('paused')
        expect(view?.completedSets).toBe(0)
        const resumed = (await restarted.resume()).unwrap()
        expect(resumed.remainingMs).toBe(23_000)
    })

    it('nothing to resume', async () => {
        expect(
            (await restartedService(t).resumeUnfinished()).unwrap()
        ).toBeUndefined()
        expect(
            (await restartedService(t).discardUnfinished()).unwrap()
        ).toBeUndefined()
    })

    it('an unreadable journal closes the session with what it has', async () => {
        await t.app.workout.start({ cameraAvailable: false })
        t.clock.set(t0 + 40_000)
        await t.app.workout.tick()
        await t.repos.settings.set(SettingKeys.workoutJournal, '{broken')
        const view = (await restartedService(t).resumeUnfinished()).unwrap()
        expect(view).toBeUndefined()
        expect(await t.repos.sessions.unfinished()).toBeUndefined()
        const closed = (
            await t.repos.sessions.between(t.clock.today(), t.clock.today())
        )[0]
        expect(closed?.setLogs).toHaveLength(1)
        expect(closed?.endedAt).toBe(t0 + 33_000)
    })

    it('discard closes the interrupted workout without resuming it', async () => {
        await t.app.workout.start({ cameraAvailable: false })
        const restarted = restartedService(t)
        expect((await restarted.discardUnfinished()).unwrap()).toBeDefined()
        expect(await t.repos.sessions.unfinished()).toBeUndefined()
        expect(
            await t.repos.settings.get(SettingKeys.workoutJournal)
        ).toBeUndefined()
        // The original process still holds it in memory: it cannot be discarded there.
        expect((await t.app.workout.discardUnfinished()).ok).toBe(false)
    })
})
