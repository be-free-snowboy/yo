import { asId, LocalDate } from '@yo/domain'
import { describe, expect, it } from 'vitest'
import { createTestApplication } from '../testing'
import { day, seed, trained } from './fixtures'

/**
 * Trial #4 G1: once an exercise is archived mid-week, its untrained sets on the
 * remaining days no longer count as planned, so the red ring does not punish a
 * decision the user made. Sets already logged before archiving still count.
 */
describe('G1: rings leave archived exercises out', () => {
    it('week report, today and the calendar drop the archived pieces after archiving', async () => {
        const t = createTestApplication()
        const seeded = await seed(
            t.repos,
            [
                { key: 'squat', sets: 2, reps: 10 },
                { key: 'plank', sets: 2, seconds: 30 },
            ],
            { date: '2026-12-14', days: ['mon', 'wed', 'fri'] }
        )
        await trained(t.repos, ['2026-12-14'], seeded.pieces, { rpe: 6 })
        t.clock.setLocal('2026-12-15', '09:00')
        const before = (await t.app.weekReport.execute()).unwrap()
        expect(before.rings?.plannedSets).toBe(12)

        ;(
            await t.app.archiveExercise.execute({
                exerciseId: asId('ex.plank'),
            })
        ).unwrap()
        const after = (await t.app.weekReport.execute()).unwrap()
        // Monday's plank sets were logged and still count; Wed and Fri lose theirs.
        expect(after.rings?.plannedSets).toBe(8)
        expect(after.rings?.completedSets).toBe(4)
        expect(after.rings?.plannedDays).toBe(3)

        const month = (await t.app.monthCalendar.execute()).unwrap()
        const week = month.weeks.find(
            (w) => w.weekStart.toString() === '2026-12-14'
        )
        expect(week?.rings?.plannedSets).toBe(8)
        const wednesday = week?.days.find((d) =>
            d.date.equals(LocalDate.of('2026-12-16'))
        )
        expect(wednesday?.rings.plannedSets).toBe(2)
    })

    it('keeps the score of weeks before the archive day', async () => {
        const t = createTestApplication()
        const seeded = await seed(
            t.repos,
            [
                { key: 'squat', sets: 2, reps: 10 },
                { key: 'plank', sets: 2, seconds: 30 },
            ],
            { date: '2026-12-07', days: ['mon', 'wed'] }
        )
        // The week of Dec 7: plank skipped on Wednesday.
        await trained(t.repos, ['2026-12-07'], seeded.pieces, { rpe: 6 })
        await trained(
            t.repos,
            ['2026-12-09'],
            seeded.pieces.filter((p) => p.exerciseId === 'ex.squat'),
            { rpe: 6 }
        )
        t.clock.setLocal('2026-12-15', '09:00')
        const week = day('2026-12-07')
        const before = (
            await t.app.weekReport.execute({ weekStart: week })
        ).unwrap().rings
        expect(before?.plannedSets).toBe(8)
        expect(before?.completedSets).toBe(6)
        ;(
            await t.app.archiveExercise.execute({
                exerciseId: asId('ex.plank'),
            })
        ).unwrap()
        const after = (
            await t.app.weekReport.execute({ weekStart: week })
        ).unwrap().rings
        expect(after?.plannedSets).toBe(before?.plannedSets)
        expect(after?.volume).toBe(before?.volume)
    })
})
