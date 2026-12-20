import { ManualClock, seed } from '@yo/application/testing'
import { Stack, router } from 'expo-router'
import {
    act,
    fireEvent,
    renderRouter,
    screen,
} from 'expo-router/testing-library'
import { createTestContainer, providersFor } from '../../testing/test-container'
import { ExercisesScreen } from '../exercises/ExercisesScreen'
import { ReadinessScreen } from '../readiness/ReadinessScreen'
import { TodayScreen } from '../today/TodayScreen'
import { WorkoutScreen } from '../workout/WorkoutScreen'

const routes = {
    _layout: () => <Stack screenOptions={{ headerShown: false }} />,
    'today/index': TodayScreen,
    'exercises/index': ExercisesScreen,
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
        expect(
            screen.getByText('다음 운동은 12월 16일 수요일이에요.')
        ).toBeTruthy()
    })
})

it('explains the wait when all days are available and the confirmed plan starts tomorrow', async () => {
    const t = createTestContainer({
        clock: ManualClock.at('2026-12-20', '18:00'),
    })
    await seed(t.repos, [{ key: 'plank', sets: 1, seconds: 20 }], {
        date: '2026-12-21',
        days: ['mon', 'tue', 'wed'],
    })
    ;(
        await t.app.updatePreferences.execute({
            weekStartsOn: 'sun',
            availableDays: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'],
        })
    ).unwrap()

    await renderRouter(routes, {
        initialUrl: '/today',
        wrapper: providersFor(t),
    })

    expect(
        await screen.findByText('아직 플랜이 시작되지 않았어요')
    ).toBeTruthy()
    expect(screen.getByText(/다음 운동은 12월 21일 월요일이에요/)).toBeTruthy()
    expect(screen.getByText(/확정된 운동일 · 월·화·수/)).toBeTruthy()
    expect(screen.queryByText('오늘은 쉬는 날이에요')).toBeNull()
    expect(screen.queryByTestId('today.start')).toBeNull()
})

it('starts an exercise explicitly added for today before the next plan begins', async () => {
    const t = createTestContainer({
        clock: ManualClock.at('2026-12-20', '18:00'),
    })
    await seed(t.repos, [{ key: 'plank', sets: 1, seconds: 20 }], {
        date: '2026-12-21',
        days: ['mon', 'sun'],
    })
    await renderRouter(routes, {
        initialUrl: '/today',
        wrapper: providersFor(t),
    })
    expect(
        await screen.findByText('아직 플랜이 시작되지 않았어요')
    ).toBeTruthy()

    await act(() => router.push('/exercises'))
    await fireEvent.press(
        await screen.findByTestId('exercise.schedule.ex.plank')
    )
    expect(
        screen.getByRole('checkbox', { name: '일요일', checked: true })
    ).toBeTruthy()
    await fireEvent.press(
        screen.getByRole('button', { name: '오늘 운동에 추가' })
    )
    expect(
        await screen.findByRole('button', { name: '오늘 운동에서 빼기' })
    ).toBeTruthy()

    await act(() => router.back())
    const start = await screen.findByTestId('today.start')
    expect(screen.getByText('플랭크')).toBeTruthy()
    await fireEvent.press(start)
    expect(await screen.findByText('오늘 컨디션 체크')).toBeTruthy()
    await fireEvent.press(screen.getByText('잘 잤어요'))
    await fireEvent.press(screen.getByText('가뿐해요'))
    await fireEvent.press(screen.getByTestId('readiness.check'))
    await fireEvent.press(await screen.findByTestId('readiness.start'))
    expect(await screen.findByTestId('workout.timer')).toBeTruthy()
    expect(screen.getByText('플랭크')).toBeTruthy()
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
