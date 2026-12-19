import { ManualClock, seed } from '@yo/application/testing'
import { Stack } from 'expo-router'
import { fireEvent, renderRouter, screen } from 'expo-router/testing-library'
import { createTestContainer, providersFor } from '../../testing/test-container'
import { ReadinessScreen } from '../readiness/ReadinessScreen'
import { TodayScreen } from '../today/TodayScreen'
import { WorkoutScreen } from '../workout/WorkoutScreen'

const routes = {
    _layout: () => <Stack screenOptions={{ headerShown: false }} />,
    'today/index': TodayScreen,
    readiness: ReadinessScreen,
    workout: WorkoutScreen,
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

/**
 * Final trial, F4: Monday was missed. On Tuesday, a day without a plan, 오늘 offers
 * Monday's workout through the readiness check instead of only "쉬는 날".
 */
describe('final trial — making up a missed planned day', () => {
    it('offers the missed day and runs it through the readiness check', async () => {
        const t = createTestContainer({
            clock: ManualClock.at('2026-12-15', '19:00'),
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
        const makeUp = await screen.findByTestId('today.makeUp')
        expect(screen.getByText('놓친 월요일 운동 하기 · 1분')).toBeTruthy()
        await fireEvent.press(makeUp)
        expect(await screen.findByText('오늘 컨디션 체크')).toBeTruthy()
        await fireEvent.press(screen.getByText('잘 잤어요'))
        await fireEvent.press(screen.getByText('가뿐해요'))
        await fireEvent.press(screen.getByTestId('readiness.check'))
        expect(await screen.findByTestId('readiness.result')).toBeTruthy()
        await fireEvent.press(screen.getByTestId('readiness.start'))
        expect(await screen.findByTestId('workout.timer')).toBeTruthy()
        expect(screen.getByText('플랭크')).toBeTruthy()
    })
})
