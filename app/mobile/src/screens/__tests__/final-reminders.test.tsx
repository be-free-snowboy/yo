import { ManualClock, seed } from '@yo/application/testing'
import { Slot } from 'expo-router'
import { renderRouter, waitFor } from 'expo-router/testing-library'
import { AppState, Text } from 'react-native'
import { StartupEffects } from '../../composition/StartupEffects'
import { createTestContainer, providersFor } from '../../testing/test-container'

jest.mock('expo-notifications', () => ({ setNotificationHandler: jest.fn() }))

/**
 * Final trial, F6: action-plan reminders are planned two weeks ahead. They were
 * re-planned only on a cold launch, so an app the OS kept suspended for two weeks ran
 * out of reminders without a word. Coming back to the foreground re-plans them.
 */
describe('final trial — reminders are re-planned in the foreground', () => {
    it('re-plans on every return to the foreground', async () => {
        const handlers: ((state: string) => void)[] = []
        const spy = jest
            .spyOn(AppState, 'addEventListener')
            .mockImplementation((type, handler) => {
                if (type === 'change') handlers.push(handler as never)
                return { remove: () => undefined } as never
            })
        const t = createTestContainer({
            clock: ManualClock.at('2026-12-14', '09:00'),
        })
        await seed(
            t.repos,
            [{ key: 'plank', sets: 1, seconds: 20, restSec: 15 }],
            {
                date: '2026-12-14',
                days: ['mon', 'wed'],
            }
        )
        const created = await t.app.createActionPlan.execute({
            weekday: 'mon',
            time: '19:00',
            place: '거실',
        })
        expect(created.ok).toBe(true)
        await renderRouter(
            {
                _layout: () => (
                    <>
                        <StartupEffects />
                        <Slot />
                    </>
                ),
                index: () => <Text>home</Text>,
            },
            { initialUrl: '/', wrapper: providersFor(t) }
        )
        await waitFor(() =>
            expect(t.notifications.pending.size).toBeGreaterThan(0)
        )
        // Three weeks later, without a cold launch: the planned reminders are spent.
        t.clock.advance(21 * 86_400_000)
        t.notifications.pending.clear()
        for (const handler of handlers) handler('active')
        await waitFor(() =>
            expect(t.notifications.pending.size).toBeGreaterThan(0)
        )
        const first = Math.min(
            ...[...t.notifications.pending.values()].map((n) => n.at)
        )
        expect(first).toBeGreaterThan(t.clock.now())
        spy.mockRestore()
    })
})
