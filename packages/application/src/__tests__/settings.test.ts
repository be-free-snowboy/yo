import { describe, expect, it } from 'vitest'
import { createTestApplication } from '../testing'
import { onboard } from './fixtures'

describe('preferences (설정)', () => {
    it('reads and changes voice and week start', async () => {
        const t = createTestApplication()
        expect((await t.app.preferences.execute()).ok).toBe(false)
        expect(
            (await t.app.updatePreferences.execute({ voiceEnabled: false })).ok
        ).toBe(false)
        await onboard(t)
        expect((await t.app.preferences.execute()).unwrap()).toEqual({
            voiceEnabled: true,
            weekStartsOn: 'mon',
        })
        const updated = (
            await t.app.updatePreferences.execute({
                voiceEnabled: false,
                weekStartsOn: 'sun',
            })
        ).unwrap()
        expect(updated).toEqual({ voiceEnabled: false, weekStartsOn: 'sun' })
        expect((await t.repos.profile.get())?.voiceEnabled).toBe(false)
        const bad = await t.app.updatePreferences.execute({
            weekStartsOn: 'someday',
        })
        expect(!bad.ok && bad.error.code).toBe('weekday.invalid')
        expect((await t.app.updatePreferences.execute({})).unwrap()).toEqual(
            updated
        )
    })
})
