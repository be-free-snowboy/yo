import { ManualClock, seed } from '@yo/application/testing'
import { Stack } from 'expo-router'
import { renderRouter, screen } from 'expo-router/testing-library'
import { createTestContainer, providersFor } from '../../testing/test-container'
import { TodayScreen } from '../today/TodayScreen'

const routes = {
    _layout: () => <Stack screenOptions={{ headerShown: false }} />,
    'today/index': TodayScreen,
}

/**
 * Final trial, F3: the week after an unreviewed week has no plan until the review is
 * decided. 오늘 must not call that day a rest day ("쉬는 날"): a user with five minutes
 * would read it and leave. It says the review comes first.
 */
describe('final trial — 오늘 while the review is waiting', () => {
    it('says the week starts with the review, not that today is a rest day', async () => {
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
        t.clock.advance(7 * 86_400_000) // next Monday, the review not done
        await renderRouter(routes, {
            initialUrl: '/today',
            wrapper: providersFor(t),
        })
        expect(await screen.findByTestId('today.review')).toBeTruthy()
        expect(screen.queryByText('오늘은 쉬는 날이에요')).toBeNull()
        expect(
            screen.getByText('리뷰를 마치면 이번 주 운동이 나와요')
        ).toBeTruthy()
    })

    it('still calls a planned day without exercises a rest day', async () => {
        const t = createTestContainer({
            clock: ManualClock.at('2026-12-15', '09:00'),
        })
        await seed(
            t.repos,
            [{ key: 'plank', sets: 1, seconds: 20, restSec: 15 }],
            {
                date: '2026-12-14',
                days: ['mon', 'wed'],
            }
        )
        await renderRouter(routes, {
            initialUrl: '/today',
            wrapper: providersFor(t),
        })
        expect(await screen.findByText('오늘은 쉬는 날이에요')).toBeTruthy()
    })
})
