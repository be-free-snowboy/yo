import { describe, expect, it } from 'vitest'
import { SettingKeys } from '../shared/setting-keys'
import { createTestApplication } from '../testing'
import { seed, trained } from './fixtures'

describe('coming back after weeks away', () => {
    it('one review restarts the schedule this week, from today', async () => {
        const t = createTestApplication()
        const seeded = await seed(
            t.repos,
            [
                { key: 'squat', sets: 2, reps: 10 },
                { key: 'plank', sets: 2, seconds: 30 },
            ],
            { date: '2026-11-30', days: ['mon', 'wed', 'fri'] }
        )
        await trained(t.repos, ['2026-11-30', '2026-12-02'], seeded.pieces, {
            rpe: 6,
        })
        // Three weeks later, on a Wednesday.
        t.clock.setLocal('2026-12-23', '08:00')
        const proposal = (await t.app.prepareReview.execute()).unwrap()
        expect(proposal.weekStart.toString()).toBe('2026-12-21')
        // Monday is gone; Wednesday (today) and Friday remain.
        expect(proposal.plan.plannedDays()).toEqual(['wed', 'fri'])
        expect(proposal.startsScheduleOn?.toString()).toBe('2026-12-23')

        const decided = (await t.app.acceptReview.execute(proposal)).unwrap()
        expect(decided.plan.weekStart.toString()).toBe('2026-12-21')
        expect(await t.repos.settings.get(SettingKeys.scheduleStartedOn)).toBe(
            '2026-12-23'
        )
        // Nothing else is waiting: no string of empty weeks to review.
        expect(
            (await t.app.today.execute({ cameraAvailable: false })).unwrap()
                .reviewDue
        ).toBe(false)

        // The restarted, partial week is reviewed onto the steady days again.
        t.clock.setLocal('2026-12-27', '20:00')
        const next = (await t.app.prepareReview.execute()).unwrap()
        expect(next.weekStart.toString()).toBe('2026-12-28')
        expect(next.plan.plannedDays().length).toBeGreaterThan(2)
    })

    it('when no planned day is left this week, it starts next week', async () => {
        const t = createTestApplication()
        const seeded = await seed(
            t.repos,
            [{ key: 'squat', sets: 2, reps: 10 }],
            {
                date: '2026-11-30',
                days: ['mon', 'wed'],
            }
        )
        await trained(t.repos, ['2026-11-30'], seeded.pieces, { rpe: 6 })
        t.clock.setLocal('2026-12-25', '08:00') // Friday
        const proposal = (await t.app.prepareReview.execute()).unwrap()
        expect(proposal.weekStart.toString()).toBe('2026-12-28')
        expect(proposal.plan.plannedDays()).toEqual(['mon', 'wed'])
    })
})
