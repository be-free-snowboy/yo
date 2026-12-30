import { seed } from '@yo/application/testing'
import { Stack } from 'expo-router'
import {
    fireEvent,
    renderRouter,
    screen,
    waitFor,
} from 'expo-router/testing-library'
import { createTestContainer, providersFor } from '../../testing/test-container'
import { TodayScreen } from '../today/TodayScreen'
import { SummaryScreen } from '../workout/SummaryScreen'
import { WorkoutScreen } from '../workout/WorkoutScreen'

const routes = {
    _layout: () => <Stack screenOptions={{ headerShown: false }} />,
    'today/index': TodayScreen,
    workout: WorkoutScreen,
    summary: SummaryScreen,
}

describe('횟수 운동: 탭 카운트 (시험 5회 전)', () => {
    it('counts by tapping, corrects with −/+, and ends the set at the target', async () => {
        const t = createTestContainer()
        await seed(t.repos, [
            { key: 'step-up', sets: 1, reps: 3, template: 'starter' },
        ])
        // The 5-minute version starts at once (no readiness question).
        await renderRouter(routes, {
            initialUrl: '/today',
            wrapper: providersFor(t),
        })
        expect(await screen.findByText('시험 5회 필요')).toBeTruthy()
        expect(screen.getByText('탭 카운트')).toBeTruthy()
        await fireEvent.press(screen.getByTestId('today.minimum'))

        // "준비 3초", then the count screen.
        expect(await screen.findByTestId('workout.timer')).toBeTruthy()
        t.clock.advance(3_000)
        expect(
            await screen.findByTestId('workout.camera', {}, { timeout: 2000 })
        ).toBeTruthy()
        expect(screen.getByText('시험 5회 전이라 탭으로 세요')).toBeTruthy()
        // No camera is running for a hand-counted set.
        expect(screen.queryByTestId('workout.cameraView')).toBeNull()
        expect(t.pose.starts).toBe(0)

        await fireEvent.press(screen.getByTestId('workout.tap'))
        await fireEvent.press(screen.getByLabelText('1회 더하기'))
        await waitFor(() => expect(t.app.workout.view()?.count).toBe(2))
        await fireEvent.press(screen.getByLabelText('1회 빼기'))
        await waitFor(() => expect(t.app.workout.view()?.count).toBe(1))
        expect(t.haptics.events).toContainEqual({
            kind: 'impact',
            style: 'medium',
        })

        await fireEvent.press(screen.getByTestId('workout.tap'))
        await fireEvent.press(screen.getByTestId('workout.tap'))
        await waitFor(() =>
            expect(screen.getByTestId('summary.screen')).toBeTruthy()
        )
        const [session] = await t.repos.sessions.between(
            t.clock.today(),
            t.clock.today()
        )
        expect(session?.minimal).toBe(true)
        expect(session?.setLogs[0]).toMatchObject({
            countedBy: 'manual',
            corrections: 2,
        })
    })
})
