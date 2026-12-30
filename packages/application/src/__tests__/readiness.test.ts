import { describe, expect, it } from 'vitest'
import { createTestApplication } from '../testing'
import { seed } from './fixtures'

const ITEMS = [
    { key: 'squat', sets: 3, reps: 10, restSec: 60 },
    { key: 'plank', sets: 2, seconds: 40, restSec: 30 },
] as const

describe('CheckReadiness (오늘 컨디션 체크, P2)', () => {
    it('a good day keeps the plan', async () => {
        const t = createTestApplication()
        await seed(t.repos, ITEMS)
        const r = (
            await t.app.checkReadiness.execute({
                sleep: 1,
                fatigue: 1,
                pain: 0,
                cameraAvailable: true,
            })
        ).unwrap()
        expect(r.assessment.level).toBe('good')
        expect(r.items.map((i) => i.dose.sets)).toEqual([3, 2])
        expect(r.minimum).toBeUndefined()
    })

    it('a caution day trims one set of strength work only', async () => {
        const t = createTestApplication()
        await seed(t.repos, ITEMS)
        const r = (
            await t.app.checkReadiness.execute({
                sleep: 3,
                fatigue: 1,
                pain: 0,
                cameraAvailable: true,
            })
        ).unwrap()
        expect(r.assessment.level).toBe('caution')
        expect(r.items.map((i) => i.dose.sets)).toEqual([3 - 1, 2])
        expect(r.items[0]?.adjustment).toBeDefined()
    })

    it('a poor day swaps to the easier variant when the user has it and offers the 5-minute version', async () => {
        const t = createTestApplication()
        // sit-to-stand is squat's easier variant.
        await seed(
            t.repos,
            [...ITEMS, { key: 'sit-to-stand', sets: 2, reps: 8 }],
            {
                days: ['fri'],
            }
        )
        const r = (
            await t.app.checkReadiness.execute({
                sleep: 3,
                fatigue: 3,
                pain: 2,
                cameraAvailable: true,
            })
        ).unwrap()
        expect(r.assessment.level).toBe('poor')
        expect(r.items[0]?.exercise.id).toBe('ex.sit-to-stand')
        expect(r.items[0]?.adjustment).toContain('대신')
        expect(r.minimum?.estimatedSeconds).toBeLessThanOrEqual(300)
        expect(r.minimum?.items.every((i) => i.dose.sets === 1)).toBe(true)
        // The workout started with the same answers is the adjusted one, flagged on the session.
        const view = (
            await t.app.workout.start({
                cameraAvailable: true,
                readiness: { sleep: 3, fatigue: 3, pain: 2 },
            })
        ).unwrap()
        expect(view.exerciseId).toBe('ex.sit-to-stand')
        const session = await t.repos.sessions.unfinished()
        expect(session?.readiness).toEqual({ sleep: 3, fatigue: 3, pain: 2 })
    })

    it('rejects answers out of range', async () => {
        const t = createTestApplication()
        await seed(t.repos, ITEMS)
        const r = await t.app.checkReadiness.execute({
            sleep: 4,
            fatigue: 1,
            pain: 0,
            cameraAvailable: true,
        })
        expect(!r.ok && r.error.code).toBe('readiness.level')
        const start = await t.app.workout.start({
            cameraAvailable: true,
            readiness: { sleep: 1, fatigue: 1, pain: 11 },
        })
        expect(start.ok).toBe(false)
    })
})

describe('BuildMinimumSession (최소 버전 세션, P1)', () => {
    it('fits today in five minutes, from the readiness-adjusted dose when given', async () => {
        const t = createTestApplication()
        await seed(t.repos, ITEMS)
        const plain = (
            await t.app.minimumSession.execute({ cameraAvailable: true })
        ).unwrap()
        expect(plain.estimatedSeconds).toBeLessThanOrEqual(300)
        const adjusted = (
            await t.app.minimumSession.execute({
                cameraAvailable: true,
                readiness: { sleep: 3, fatigue: 3, pain: 0 },
            })
        ).unwrap()
        expect(adjusted.estimatedSeconds).toBeLessThanOrEqual(
            plain.estimatedSeconds
        )
        const bad = await t.app.minimumSession.execute({
            cameraAvailable: true,
            readiness: { sleep: 0, fatigue: 1, pain: 0 },
        })
        expect(bad.ok).toBe(false)
    })

    it('there is nothing to shorten on a rest day', async () => {
        const t = createTestApplication()
        await seed(t.repos, ITEMS, { days: ['mon'] })
        const r = await t.app.minimumSession.execute({ cameraAvailable: true })
        expect(!r.ok && r.error.code).toBe('workout.nothing_today')
        const start = await t.app.workout.start({ cameraAvailable: true })
        expect(!start.ok && start.error.code).toBe('workout.nothing_today')
    })

    it('a minimal workout is flagged on the session and its sets are adjusted', async () => {
        const t = createTestApplication()
        await seed(t.repos, [{ key: 'plank', sets: 3, seconds: 600 }])
        await t.app.workout.start({ cameraAvailable: false, minimal: true })
        t.clock.advance(3_600_000)
        await t.app.workout.tick()
        const session = (
            await t.repos.sessions.between(t.clock.today(), t.clock.today())
        )[0]!
        expect(session.minimal).toBe(true)
        expect(session.setLogs).toHaveLength(1)
        expect(session.setLogs[0]?.adjusted).toBe(true)
    })

    it('an extra workout can train another day of this week', async () => {
        const t = createTestApplication()
        await seed(t.repos, ITEMS, { days: ['mon'] })
        const view = (
            await t.app.workout.start({
                cameraAvailable: false,
                planDay: 'mon',
            })
        ).unwrap()
        expect(view.exerciseId).toBe('ex.squat')
    })
})
