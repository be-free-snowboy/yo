import { describe, expect, it } from 'vitest'
import { Session, SetLogs, WeekPlan, asId } from '@yo/domain'
import { createTestApplication } from '../testing'
import { FRIDAY, day, onboard, seed } from './fixtures'

describe('GetTodayOverview (오늘 화면)', () => {
    it('needs a profile', async () => {
        const t = createTestApplication()
        const r = await t.app.today.execute({ cameraAvailable: true })
        expect(!r.ok && r.error.code).toBe('app.not_onboarded')
    })

    it('uses the confirmed workout date after a gap and skips a pending proposal', async () => {
        const t = createTestApplication()
        const { plan } = await seed(t.repos, [{ key: 'plank', sets: 1 }], {
            date: '2026-12-28',
            days: ['thu'],
        })
        await t.repos.plans.save(
            WeekPlan.create({
                id: asId('plan.pending'),
                weekStart: day('2026-12-21'),
                days: plan.days,
                status: 'proposed',
            }).unwrap()
        )

        const today = (
            await t.app.today.execute({ cameraAvailable: false })
        ).unwrap()
        const schedule = (await t.app.workoutSchedule.execute()).unwrap()
        expect(today.schedule).toEqual(schedule)
        expect(schedule.current).toBeUndefined()
        expect(schedule.upcoming?.weekStart.toString()).toBe('2026-12-28')
        expect(schedule.upcoming?.days).toEqual(['thu'])
        expect(schedule.nextWorkoutDate?.toString()).toBe('2026-12-31')
    })

    it('finds the next workout when a change of week start makes plans overlap', async () => {
        const t = createTestApplication()
        t.clock.setLocal('2026-12-20', '18:00')
        const { plan } = await seed(t.repos, [{ key: 'plank', sets: 1 }], {
            date: '2026-12-14',
            days: ['mon'],
        })
        await t.repos.plans.save(
            WeekPlan.create({
                id: asId('plan.sunday-start'),
                weekStart: day('2026-12-20'),
                days: plan.days,
                status: 'active',
            }).unwrap()
        )

        const schedule = (await t.app.workoutSchedule.execute()).unwrap()
        expect(schedule.current?.weekStart.toString()).toBe('2026-12-14')
        expect(schedule.upcoming?.weekStart.toString()).toBe('2026-12-20')
        expect(schedule.nextWorkoutDate?.toString()).toBe('2026-12-21')
    })

    it("shows today's exercises, rings, the readiness question and the 5-minute version", async () => {
        const t = createTestApplication()
        await onboard(t)
        const today = (
            await t.app.today.execute({ cameraAvailable: true })
        ).unwrap()
        expect(today.date.toString()).toBe(FRIDAY)
        expect(today.items.length).toBeGreaterThan(2)
        expect(today.askReadiness).toBe(true)
        expect(today.trainedToday).toBe(false)
        expect(today.weekRings?.plannedDays).toBe(2)
        expect(today.dayRings.planned).toBe(true)
        expect(today.minimumSession.available).toBe(true)
        expect(today.minimumSession.estimatedSeconds).toBeLessThanOrEqual(300)
        expect(today.reviewDue).toBe(false)
        // A starter template is never used by the camera before its trial.
        const stepUp = today.items.find((i) => i.exerciseId === 'ex.step-up')
        expect(stepUp?.needsTrial).toBe(true)
        expect(stepUp?.mode).toBe('manual')
    })

    it('uses the camera for calibrated templates when the camera is available', async () => {
        const t = createTestApplication()
        await seed(t.repos, [{ key: 'step-up', sets: 2, reps: 10 }])
        const withCamera = (
            await t.app.today.execute({ cameraAvailable: true })
        ).unwrap()
        expect(withCamera.items[0]?.mode).toBe('camera')
        const without = (
            await t.app.today.execute({ cameraAvailable: false })
        ).unwrap()
        expect(without.items[0]?.mode).toBe('manual')
    })

    it('lists the morning pain questions and an interrupted workout', async () => {
        const t = createTestApplication()
        const { pieces } = await seed(t.repos, [
            { key: 'plank', sets: 1, seconds: 30 },
        ])
        const piece = pieces[0]!
        const yesterday = day(FRIDAY).addDays(-1)
        const log = (sessionId: string) =>
            SetLogs.create({
                sessionId: asId(sessionId),
                exerciseId: piece.exerciseId,
                setPieceId: piece.id,
                setIndex: 0,
                achieved: 30,
                target: 30,
                targetType: 'time',
                countedBy: 'timer',
                corrections: 0,
                startedAt: 1,
                endedAt: 2,
            }).unwrap()
        const done = Session.start({
            id: asId('s1'),
            date: yesterday,
            startedAt: 1,
        })
            .recordSet(log('s1'))
            .unwrap()
            .finish(3)
            .unwrap()
        await t.repos.sessions.save(done)
        const running = Session.start({
            id: asId('s2'),
            date: day(FRIDAY),
            startedAt: 5,
        })
            .recordSet(log('s2'))
            .unwrap()
        await t.repos.sessions.save(running)
        const today = (
            await t.app.today.execute({ cameraAvailable: true })
        ).unwrap()
        expect(today.morningPainDue).toEqual(['s1'])
        expect(today.unfinishedSessionId).toBe('s2')
        expect(today.trainedToday).toBe(true)
        expect(today.askReadiness).toBe(false)
    })

    it('has nothing to do on a rest day', async () => {
        const t = createTestApplication()
        await seed(t.repos, [{ key: 'plank', sets: 1 }], { days: ['mon'] })
        const today = (
            await t.app.today.execute({ cameraAvailable: false })
        ).unwrap()
        expect(today.items).toEqual([])
        expect(today.askReadiness).toBe(false)
        expect(today.minimumSession.available).toBe(false)
    })
})
