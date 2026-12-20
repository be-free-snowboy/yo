import { describe, expect, it } from 'vitest'
import { asId } from '@yo/domain'
import { createTestApplication } from '../testing'
import { day, seed, trained } from './fixtures'

async function twoWeeks() {
    const t = createTestApplication()
    const first = await seed(
        t.repos,
        [
            { key: 'squat', sets: 2, reps: 10 },
            { key: 'plank', sets: 2, seconds: 30 },
        ],
        { date: '2026-12-07', days: ['mon', 'wed'] }
    )
    await trained(t.repos, ['2026-12-07', '2026-12-09'], first.pieces, {
        achieved: (p) => (p.target.type === 'reps' ? 12 : 30),
    })
    t.clock.setLocal('2026-12-13', '20:00')
    await t.app.acceptReview.execute(
        (await t.app.prepareReview.execute()).unwrap()
    )
    const pieces = await t.repos.setPieces.currentAt(day('2026-12-14'))
    await trained(t.repos, ['2026-12-14', '2026-12-17'], pieces, {
        achieved: (p) => (p.target.type === 'reps' ? 13 : 35),
    })
    t.clock.setLocal('2026-12-18', '20:00')
    return t
}

describe('reports (리포트)', () => {
    it('week report: rings, a ring per day with a star for an unplanned day, balance, records, feedback', async () => {
        const t = await twoWeeks()
        const report = (await t.app.weekReport.execute()).unwrap()
        expect(report.weekStart.toString()).toBe('2026-12-14')
        expect(report.rings?.plannedDays).toBe(2)
        // Thursday was not planned: it makes up for the missed Wednesday.
        expect(report.rings?.trainedDays).toBe(2)
        expect(report.days).toHaveLength(7)
        const thursday = report.days[3]!
        expect(thursday.extra).toBe(true)
        expect(report.muscleBalance[0]?.sets).toBeGreaterThan(0)
        expect(report.newRecords.map((r) => r.kind)).toContain('mostReps')
        expect(report.feedback?.sentences).toHaveLength(3)
        const earlier = (
            await t.app.weekReport.execute({ weekStart: day('2026-12-07') })
        ).unwrap()
        expect(earlier.rings?.consistency).toBe(1)
        const empty = (
            await t.app.weekReport.execute({ weekStart: day('2026-11-02') })
        ).unwrap()
        expect(empty.rings).toBeUndefined()
        expect(empty.feedback).toBeUndefined()
    })

    it('month calendar and day detail', async () => {
        const t = await twoWeeks()
        const month = (await t.app.monthCalendar.execute()).unwrap()
        expect(month.month).toBe(12)
        const row = month.weeks.find(
            (w) => w.weekStart.toString() === '2026-12-14'
        )
        expect(row?.changedGoals).toBeGreaterThan(0)
        expect(row?.rings?.trainedDays).toBe(2)
        const detail = (
            await t.app.dayDetail.execute({ date: day('2026-12-07') })
        ).unwrap()
        expect(detail).toHaveLength(1)
        expect(detail[0]?.setLogs.length).toBe(4)
        expect(
            (
                await t.app.monthCalendar.execute({ anyDay: day('2026-11-03') })
            ).unwrap().month
        ).toBe(11)
    })

    it('exercise progress: weekly volume, trend line and records', async () => {
        const t = await twoWeeks()
        const progress = (
            await t.app.exerciseProgress.execute({ weeks: 3 })
        ).unwrap()
        const squat = progress.find((p) => p.exercise.id === asId('ex.squat'))!
        expect(squat.trend.weeks.map((w) => w.volume)).toEqual([0, 48, 52])
        expect(squat.trend.weeks[2]?.goalChanged).toBe(true)
        expect(squat.trend.line).toBeDefined()
        expect(squat.records?.mostReps?.value).toBe(13)
    })

    it('needs a profile', async () => {
        const t = createTestApplication()
        expect((await t.app.weekReport.execute()).ok).toBe(false)
        expect((await t.app.monthCalendar.execute()).ok).toBe(false)
        expect((await t.app.exerciseProgress.execute()).ok).toBe(false)
    })
})
