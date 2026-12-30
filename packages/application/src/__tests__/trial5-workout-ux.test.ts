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

/** Feeds frames one by one, moving the clock with them (a live camera). */
function feed(t: TestApplication, frames: readonly { timestampMs: number }[]) {
    for (const frame of frames) {
        t.clock.set(frame.timestampMs)
        t.pose.emit([frame as never])
    }
}

const stepUps = () =>
    new SyntheticPoseStream(new StepUp(0.2), { seed: 11 }).still(2500)

async function cameraSet(reps = 10) {
    const t = createTestApplication()
    await seed(t.repos, [{ key: 'step-up', sets: 1, reps }])
    const t0 = t.clock.now()
    await t.app.workout.start({ cameraAvailable: true })
    return { t, t0 }
}

describe('trial #5 P8 — a movement the camera did not count is never dropped silently', () => {
    it('shows the rejected rep for about 4 s, then lets it go', async () => {
        const { t, t0 } = await cameraSet()
        // Two good step-ups, then one far too fast for the template.
        feed(t, stepUps().reps(2, 2000).reps(1, 500).still(300).frames(t0))
        const view = t.app.workout.view()!
        expect(view.count).toBe(2)
        expect(view.rejected?.reason).toBe('tooFast')
        const at = view.rejected!.at

        t.clock.set(at + 3_900)
        expect((await t.app.workout.tick()).unwrap().rejected).toBeDefined()
        t.clock.set(at + 4_000)
        expect((await t.app.workout.tick()).unwrap().rejected).toBeUndefined()
    })

    it('offers no +1 for a lone first rep that no second rep confirmed (M8)', async () => {
        const { t, t0 } = await cameraSet()
        const shown = new Set<string>()
        for (const frame of stepUps()
            .still(6000)
            .reps(1, 2000)
            .still(8000)
            .frames(t0)) {
            feed(t, [frame])
            const reason = t.app.workout.view()?.rejected?.reason
            if (reason) shown.add(reason)
        }
        expect(t.app.workout.view()?.count).toBe(0)
        expect([...shown]).toEqual([])
    })

    it('+1 counts it and takes the notice away', async () => {
        const { t, t0 } = await cameraSet()
        feed(t, stepUps().reps(2, 2000).reps(1, 500).still(300).frames(t0))
        expect(t.app.workout.view()?.rejected).toBeDefined()
        const corrected = (await t.app.workout.adjust(1)).unwrap()
        expect(corrected.count).toBe(3)
        expect(corrected.rejected).toBeUndefined()
    })

    it('says "화면 안으로 들어와 주세요" for a rep partly out of frame', async () => {
        const { t, t0 } = await cameraSet()
        // The third step-up loses the body for 800 ms (frames stop arriving).
        const frames = stepUps()
            .reps(3, 2000)
            .still(1500)
            .frames(t0)
            .filter(
                (f) =>
                    !(f.timestampMs > t0 + 7_000 && f.timestampMs < t0 + 7_800)
            )
        feed(t, frames)
        const view = t.app.workout.view()!
        expect(view.count).toBe(2)
        expect(view.rejected?.reason).toBe('outOfFrame')
        const outOfFrame = t.audio.played.filter((c) => c.key === 'outOfFrame')
        expect(outOfFrame).toHaveLength(1)
        expect(outOfFrame[0]?.text).toBe('화면 안으로 들어와 주세요.')
    })
})

describe('trial #5 P9 — a camera set the camera cannot count', () => {
    it('countByHand turns the set into tap counting and keeps its count', async () => {
        const { t, t0 } = await cameraSet(4)
        feed(t, stepUps().reps(2, 2000).still(300).frames(t0))
        expect(t.app.workout.view()?.count).toBe(2)

        const view = (await t.app.workout.countByHand()).unwrap()
        expect(view).toMatchObject({
            mode: 'camera',
            tapCounting: true,
            count: 2,
        })
        expect(t.pose.running).toBe(false)
        await t.app.workout.tap()
        const done = (await t.app.workout.tap()).unwrap()
        expect(done.phase).toBe('finished')
        const log = (
            await t.repos.sessions.between(t.clock.today(), t.clock.today())
        )[0]?.setLogs[0]
        expect(log).toMatchObject({ achieved: 4, countedBy: 'manual' })
        // The user chose it: no "카메라 카운트가 불안정해요".
        expect(t.audio.played.map((c) => c.key)).not.toContain('cameraFallback')
    })

    it('a pause (camera off, e.g. while asking for camera access) does not trip the 10 Hz gate', async () => {
        const { t, t0 } = await cameraSet(3)
        await t.app.workout.pause()
        // The app comes back to the foreground a few times while paused (설정 → back).
        for (let i = 0; i < 12; i++) {
            t.clock.advance(1_000)
            await t.app.workout.tick()
        }
        await t.app.workout.resume()
        expect(t.pose.running).toBe(true)
        const resumedAt = t.clock.now()
        feed(t, stepUps().reps(3, 2000).still(8000).frames(resumedAt))
        expect(t.app.workout.view()?.rateLevel).toBe('normal')
        await t.app.workout.tick()
        const log = (
            await t.repos.sessions.between(t.clock.today(), t.clock.today())
        )[0]?.setLogs[0]
        expect(t0).toBeLessThan(resumedAt)
        expect(log).toMatchObject({ achieved: 3, countedBy: 'camera' })
    })
})

describe('trial #5 P10 — the voice toggle on the run screens', () => {
    const plank = [{ key: 'plank', sets: 2, seconds: 40, restSec: 20 }] as const

    it('off cancels the cues ahead and keeps the coach quiet; on re-plans the current phase', async () => {
        const t = createTestApplication()
        await seed(t.repos, plank)
        const started = (
            await t.app.workout.start({ cameraAvailable: false })
        ).unwrap()
        expect(started.voice).toBe(true)
        expect(t.audio.scheduled.length).toBeGreaterThan(0)

        const off = (await t.app.workout.setVoice(false)).unwrap()
        expect(off.voice).toBe(false)
        expect(t.audio.scheduled).toEqual([])
        // Into the first set: nothing new is scheduled while voice is off.
        t.clock.advance(3_000)
        expect((await t.app.workout.tick()).unwrap().phase).toBe('work')
        expect(t.audio.scheduled).toEqual([])

        // 10 s into the 40 s set, voice back on: only what is still ahead.
        t.clock.advance(10_000)
        const now = t.clock.now()
        const on = (await t.app.workout.setVoice(true)).unwrap()
        expect(on.voice).toBe(true)
        const keys = t.audio.scheduled.map((c) => c.cue.key)
        expect(keys).toEqual(
            expect.arrayContaining(['half', 'secondsLeft', 'countdown'])
        )
        expect(keys).not.toContain('setStart')
        expect(t.audio.scheduled.every((c) => c.at >= now - 250)).toBe(true)
        // The 설정 preference stays the default for the next workout.
        expect((await t.repos.profile.get())?.voiceEnabled).toBe(true)
    })

    it('starts from the 설정 preference', async () => {
        const t = createTestApplication()
        await seed(t.repos, plank)
        const profile = (await t.repos.profile.get())!
        await t.repos.profile.save(
            profile.update({ voiceEnabled: false }).unwrap()
        )
        const started = (
            await t.app.workout.start({ cameraAvailable: false })
        ).unwrap()
        expect(started.voice).toBe(false)
        expect(t.audio.scheduled).toEqual([])
    })
})

describe('trial #5 P12 — a workout that ended while the app was closed', () => {
    it('offers its summary on 오늘 until it is answered', async () => {
        const t = createTestApplication()
        await seed(t.repos, [
            { key: 'plank', sets: 2, seconds: 30, restSec: 20 },
        ])
        await t.app.workout.start({ cameraAvailable: false })
        // The app dies; both timed sets elapse meanwhile.
        t.clock.advance(5 * 60_000)
        const resumed = (await restartedService(t).resumeUnfinished()).unwrap()
        expect(resumed?.phase).toBe('finished')

        const today = (
            await t.app.today.execute({ cameraAvailable: false })
        ).unwrap()
        expect(today.summaryDue).toEqual({
            sessionId: resumed?.sessionId,
            completedSets: 2,
            metSets: 2,
        })

        await t.app.workoutSummary.execute({
            sessionId: resumed!.sessionId,
            painAfter: 0,
        })
        const answered = (
            await t.app.today.execute({ cameraAvailable: false })
        ).unwrap()
        expect(answered.summaryDue).toBeUndefined()
    })
})
