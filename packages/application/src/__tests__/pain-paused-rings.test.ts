import { LocalDate } from '@yo/domain'
import { describe, expect, it } from 'vitest'
import { createTestApplication } from '../testing'
import { seed, trained } from './fixtures'

/**
 * Found by the e2e rehab journey: after a red light, the rest of the plan week holds the
 * exercise back ("통증 때문에 이번 주는 쉬어요"), yet the rings still counted its planned
 * sets — the 오늘 screen listed three exercises and scored the day out of four, and the
 * week's red ring read as a set the user skipped. A pause the coach makes is not a missed
 * set, as for an archived exercise (G1); sets the user did anyway still count.
 */
describe('rings leave out sets paused for pain (P3)', () => {
    async function redOnWednesday() {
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
        await trained(t.repos, ['2026-12-16'], seeded.pieces, {
            rpe: 6,
            light: 'red',
            painful: ['ex.squat'],
        })
        t.clock.setLocal('2026-12-18', '09:00')
        return { t, seeded }
    }

    it('today scores the day against what it offers', async () => {
        const { t } = await redOnWednesday()
        const today = (
            await t.app.today.execute({ cameraAvailable: false })
        ).unwrap()
        expect(today.painPaused.map((p) => p.exerciseId)).toEqual(['ex.squat'])
        expect(today.items.map((i) => i.exerciseId)).toEqual(['ex.plank'])
        expect(today.dayRings.plannedSets).toBe(2)
        expect(today.weekRings?.plannedSets).toBe(10)
    })

    it('the week report and the calendar count the paused sets as not planned', async () => {
        const { t, seeded } = await redOnWednesday()
        await trained(
            t.repos,
            ['2026-12-18'],
            seeded.pieces.filter((p) => p.exerciseId === 'ex.plank'),
            { rpe: 6 }
        )
        const rings = (await t.app.weekReport.execute()).unwrap().rings
        expect(rings).toMatchObject({
            plannedSets: 10,
            completedSets: 10,
            volume: 1,
        })
        const month = (await t.app.monthCalendar.execute()).unwrap()
        const week = month.weeks.find(
            (w) => w.weekStart.toString() === '2026-12-14'
        )
        expect(week?.rings?.plannedSets).toBe(10)
        const friday = week?.days.find((d) =>
            d.date.equals(LocalDate.of('2026-12-18'))
        )
        expect(friday?.rings).toMatchObject({ plannedSets: 2, volume: 1 })
    })

    it('a paused exercise done anyway still counts, and the next week is untouched', async () => {
        const { t, seeded } = await redOnWednesday()
        await trained(t.repos, ['2026-12-18'], seeded.pieces, { rpe: 6 })
        const rings = (await t.app.weekReport.execute()).unwrap().rings
        expect(rings).toMatchObject({ plannedSets: 12, completedSets: 12 })
        // The Monday before the red light keeps its squats.
        const monday = (await t.app.weekReport.execute()).unwrap().days[0]
        expect(monday?.plannedSets).toBe(4)
    })
})
