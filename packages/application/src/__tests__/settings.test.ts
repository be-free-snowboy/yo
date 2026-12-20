import { describe, expect, it } from 'vitest'
import { createTestApplication } from '../testing'
import { onboard, seed, trained } from './fixtures'

describe('preferences (설정)', () => {
    it('reads and changes voice and week start', async () => {
        const t = createTestApplication()
        expect((await t.app.preferences.execute()).ok).toBe(false)
        expect(
            (await t.app.updatePreferences.execute({ voiceEnabled: false })).ok
        ).toBe(false)
        await onboard(t)
        expect((await t.app.preferences.execute()).unwrap()).toMatchObject({
            voiceEnabled: true,
            weekStartsOn: 'mon',
            availableDays: ['mon', 'wed', 'fri', 'sun'],
        })
        const updated = (
            await t.app.updatePreferences.execute({
                voiceEnabled: false,
                weekStartsOn: 'sun',
            })
        ).unwrap()
        expect(updated).toMatchObject({
            voiceEnabled: false,
            weekStartsOn: 'sun',
        })
        expect((await t.repos.profile.get())?.voiceEnabled).toBe(false)
        const bad = await t.app.updatePreferences.execute({
            weekStartsOn: 'someday',
        })
        expect(!bad.ok && bad.error.code).toBe('weekday.invalid')
        expect((await t.app.updatePreferences.execute({})).unwrap()).toEqual(
            updated
        )
    })

    it('changes available days, equipment and sore areas (trial #4, H1)', async () => {
        const t = createTestApplication()
        await onboard(t)
        const updated = (
            await t.app.updatePreferences.execute({
                availableDays: ['tue', 'sat'],
                equipment: ['mat'],
                soreAreas: ['knee'],
            })
        ).unwrap()
        expect(updated).toMatchObject({
            availableDays: ['tue', 'sat'],
            equipment: ['mat'],
            soreAreas: ['knee'],
        })
        const none = await t.app.updatePreferences.execute({
            availableDays: [],
        })
        expect(none.ok).toBe(false)
        expect((await t.repos.profile.get())?.availableDays).toEqual([
            'tue',
            'sat',
        ])
    })

    it('new available days re-lay the next week on them (trial #4, H1)', async () => {
        const t = createTestApplication()
        const seeded = await seed(
            t.repos,
            [{ key: 'squat', sets: 2, reps: 10 }],
            { date: '2026-12-14', days: ['mon', 'wed', 'fri'] }
        )
        await trained(t.repos, ['2026-12-14', '2026-12-16'], seeded.pieces, {
            rpe: 6,
        })
        t.clock.setLocal('2026-12-17', '09:00')
        ;(
            await t.app.updatePreferences.execute({
                availableDays: ['sat', 'sun'],
            })
        ).unwrap()
        t.clock.setLocal('2026-12-20', '20:00')
        const proposal = (await t.app.prepareReview.execute()).unwrap()
        const days = proposal.plan.plannedDays()
        expect(days.length).toBeGreaterThan(0)
        for (const d of days) expect(['sat', 'sun']).toContain(d)
    })
})
