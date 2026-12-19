import { describe, expect, it } from 'vitest'
import { LocalDate, Session, asId } from '@yo/domain'
import { usualPain } from '../pain/pain-baseline'
import { createTestApplication, type TestApplication } from '../testing'
import { seed } from './fixtures'

async function finishedWorkout(t: TestApplication) {
    await seed(t.repos, [
        { key: 'plank', sets: 1, seconds: 30 },
        { key: 'bird-dog', sets: 1, seconds: 30 },
    ])
    await t.app.workout.start({ cameraAvailable: false })
    t.clock.advance(300_000)
    const view = (await t.app.workout.tick()).unwrap()
    return view.sessionId
}

describe('pain traffic light (P3)', () => {
    it('green after the workout: nothing more to ask', async () => {
        const t = createTestApplication()
        const sessionId = await finishedWorkout(t)
        const r = (
            await t.app.workoutSummary.execute({
                sessionId,
                painAfter: 1,
                rpe: 6,
            })
        ).unwrap()
        expect(r.verdict.light).toBe('green')
        expect(r.askWhichExercises).toBe(false)
        const session = await t.repos.sessions.get(sessionId)
        expect(session?.rpe).toBe(6)
        expect(session?.painAfter).toBe(1)
    })

    it('not green: asks which exercise hurt and scopes the light to it', async () => {
        const t = createTestApplication()
        const sessionId = await finishedWorkout(t)
        const r = (
            await t.app.workoutSummary.execute({ sessionId, painAfter: 4 })
        ).unwrap()
        expect(r.verdict.light).toBe('yellow')
        expect(r.askWhichExercises).toBe(true)
        expect(r.performedExercises.map((e) => e.name)).toEqual([
            '플랭크',
            '버드독',
        ])
        const marked = (
            await t.app.painfulExercises.execute({
                sessionId,
                exerciseIds: [asId('ex.plank')],
            })
        ).unwrap()
        expect(marked.light).toBe('yellow')
        const session = (await t.repos.sessions.get(sessionId))!
        expect(session.lightFor(asId('ex.plank'))).toBe('yellow')
        expect(session.lightFor(asId('ex.bird-dog'))).toBe('green')
        const wrong = await t.app.painfulExercises.execute({
            sessionId,
            exerciseIds: [asId('ex.squat')],
        })
        expect(!wrong.ok && wrong.error.code).toBe('session.painful_exercise')
    })

    it('the next morning can turn the light red (pain rose by 2 or more)', async () => {
        const t = createTestApplication()
        const sessionId = await finishedWorkout(t)
        await t.app.workoutSummary.execute({ sessionId, painAfter: 2 })
        const r = (
            await t.app.morningPain.execute({ sessionId, pain: 4 })
        ).unwrap()
        expect(r.verdict.light).toBe('red')
        expect(r.verdict.seekAdvice).toBe(true)
        expect((await t.repos.sessions.get(sessionId))?.light).toBe('red')
    })

    it('a morning answer without the after-session one is judged on its own', async () => {
        const t = createTestApplication()
        const sessionId = await finishedWorkout(t)
        const r = (
            await t.app.morningPain.execute({ sessionId, pain: 1 })
        ).unwrap()
        expect(r.verdict.light).toBe('yellow') // not back to the usual 0
        // The summary afterwards keeps the morning answer in the judgement.
        const after = (
            await t.app.workoutSummary.execute({ sessionId, painAfter: 0 })
        ).unwrap()
        expect(after.verdict.light).toBe('yellow')
    })

    it('validates answers and the session', async () => {
        const t = createTestApplication()
        const sessionId = await finishedWorkout(t)
        expect(
            (await t.app.workoutSummary.execute({ sessionId, painAfter: 11 }))
                .ok
        ).toBe(false)
        expect(
            (
                await t.app.workoutSummary.execute({
                    sessionId,
                    painAfter: 1,
                    rpe: 0,
                })
            ).ok
        ).toBe(false)
        expect(
            (await t.app.morningPain.execute({ sessionId, pain: -1 })).ok
        ).toBe(false)
        const missing = await t.app.workoutSummary.execute({
            sessionId: asId('nope'),
            painAfter: 1,
        })
        expect(!missing.ok && missing.error.code).toBe('app.session_not_found')
        expect(
            (
                await t.app.painfulExercises.execute({
                    sessionId: asId('nope'),
                    exerciseIds: [],
                })
            ).ok
        ).toBe(false)
    })

    it('the summary waits until the workout is over', async () => {
        const t = createTestApplication()
        await seed(t.repos, [{ key: 'plank', sets: 2, seconds: 30 }])
        const view = (
            await t.app.workout.start({ cameraAvailable: false })
        ).unwrap()
        const r = await t.app.workoutSummary.execute({
            sessionId: view.sessionId,
            painAfter: 1,
        })
        expect(!r.ok && r.error.code).toBe('pain.session_running')
    })

    it('the usual pain is the median of recent readiness answers', () => {
        const at = (pain: number, i: number) =>
            Session.start({
                id: asId(`s${i}`),
                date: LocalDate.of('2026-12-10'),
                startedAt: i,
                readiness: { sleep: 1, fatigue: 1, pain: pain as never },
            })
        expect(usualPain([])).toBe(0)
        expect(usualPain([at(1, 1), at(3, 2), at(2, 3)])).toBe(2)
        expect(usualPain([at(1, 1), at(2, 2)])).toBe(1.5)
    })
})
