import { ManualClock, seed } from '@yo/application/testing'
import { Stack, router } from 'expo-router'
import {
    act,
    fireEvent,
    renderRouter,
    screen,
} from 'expo-router/testing-library'
import { createTestContainer, providersFor } from '../../testing/test-container'
import { EnrollmentScreen } from '../enrollment/EnrollmentScreen'
import { ExercisesScreen } from '../exercises/ExercisesScreen'
import { NewExerciseScreen } from '../exercises/NewExerciseScreen'

const routes = {
    _layout: () => <Stack screenOptions={{ headerShown: false }} />,
    'exercises/index': ExercisesScreen,
    'exercise-new': NewExerciseScreen,
    'enrollment/[exerciseId]': EnrollmentScreen,
}

/**
 * Trial #5, P3: 동작 등록 is a full-screen modal without a header, which iOS does not
 * dismiss by a swipe. Every state must offer a way back, or the user is stranded.
 */
describe('trial #5 — 동작 등록 can always be left', () => {
    async function open(cameraAvailable: boolean) {
        const t = createTestContainer({
            clock: ManualClock.at('2026-12-18', '09:00'),
        })
        t.device.cameraAvailable = cameraAvailable
        await seed(t.repos, [
            { key: 'step-up', sets: 2, reps: 10, template: 'starter' },
        ])
        await renderRouter(routes, {
            initialUrl: '/exercises',
            wrapper: providersFor(t),
        })
        expect(await screen.findByText('스텝업')).toBeTruthy()
        await act(async () => router.push('/enrollment/ex.step-up'))
        return t
    }

    it('without a pose camera', async () => {
        await open(false)
        expect(await screen.findByTestId('enrollment.noCamera')).toBeTruthy()
        await fireEvent.press(screen.getByTestId('enrollment.close'))
        expect(screen.queryByTestId('enrollment.noCamera')).toBeNull()
        expect(screen.getByText('스텝업')).toBeTruthy()
    })

    it('in the middle of the 5-rep trial, which stops the camera', async () => {
        const t = await open(true)
        expect(
            await screen.findByTestId('enrollment.readyForTrial')
        ).toBeTruthy()
        await fireEvent.press(screen.getByTestId('enrollment.startTrial'))
        expect(
            await screen.findByTestId('enrollment.trialRunning')
        ).toBeTruthy()
        expect(t.pose.running).toBe(true)
        await fireEvent.press(screen.getByTestId('enrollment.close'))
        expect(screen.queryByTestId('enrollment.trialRunning')).toBeNull()
        expect(t.pose.running).toBe(false)
    })
})

describe('trial #5 — 운동 등록 says when a new exercise starts', () => {
    it('names next week', async () => {
        const t = createTestContainer()
        await seed(t.repos, [{ key: 'plank', sets: 2, seconds: 30 }])
        await renderRouter(routes, {
            initialUrl: '/exercise-new',
            wrapper: providersFor(t),
        })
        expect(
            await screen.findByText(/새 운동은 다음 주 계획부터 들어가요/)
        ).toBeTruthy()
    })
})
