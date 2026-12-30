import { seed } from '@yo/application/testing'
import { Stack } from 'expo-router'
import {
    fireEvent,
    renderRouter,
    screen,
    waitFor,
} from 'expo-router/testing-library'
import { createTestContainer, providersFor } from '../../testing/test-container'
import { ReadinessScreen } from '../readiness/ReadinessScreen'
import { TodayScreen } from '../today/TodayScreen'
import { SummaryScreen } from '../workout/SummaryScreen'
import { WorkoutScreen } from '../workout/WorkoutScreen'

const routes = {
    _layout: () => <Stack screenOptions={{ headerShown: false }} />,
    'today/index': TodayScreen,
    readiness: ReadinessScreen,
    workout: WorkoutScreen,
    summary: SummaryScreen,
}

describe('타이머 운동: 오늘 → 컨디션 체크 → 실행 → 요약', () => {
    it('runs a timed workout hands-free and records the summary with the pain light', async () => {
        const t = createTestContainer()
        await seed(t.repos, [
            { key: 'plank', sets: 2, seconds: 20, restSec: 15 },
        ])
        await renderRouter(routes, {
            initialUrl: '/today',
            wrapper: providersFor(t),
        })

        expect(await screen.findByText('플랭크')).toBeTruthy()
        expect(screen.getByText('2세트 × 20초')).toBeTruthy()
        await fireEvent.press(screen.getByTestId('today.start'))

        // Readiness: three taps, then today's adjusted workout.
        expect(await screen.findByText('오늘 컨디션 체크')).toBeTruthy()
        await fireEvent.press(screen.getByText('잘 잤어요'))
        await fireEvent.press(screen.getByText('가뿐해요'))
        await fireEvent.press(screen.getByTestId('readiness.check'))
        expect(await screen.findByTestId('readiness.result')).toBeTruthy()
        await fireEvent.press(screen.getByTestId('readiness.start'))

        // The timer screen: prepare countdown for the plank, then work and rest by themselves.
        expect(await screen.findByTestId('workout.timer')).toBeTruthy()
        expect(screen.getByText('플랭크')).toBeTruthy()
        expect(screen.getByText('1/2세트')).toBeTruthy()
        expect(t.liveActivity.states.length).toBeGreaterThan(0)
        expect(t.audio.scheduled.length).toBeGreaterThan(0)
        expect(t.notifications.pending.size).toBeGreaterThan(0)

        // Long-press-free path: the 64-pt pause button pauses and resumes.
        await fireEvent.press(screen.getByTestId('workout.pause'))
        expect(await screen.findByLabelText('계속')).toBeTruthy()
        await fireEvent.press(screen.getByTestId('workout.pause'))
        expect(await screen.findByLabelText('일시정지')).toBeTruthy()

        // The phone lies on the floor: the whole workout elapses on the wall clock.
        t.clock.advance(3_000 + 20_000 + 15_000 + 20_000 + 1_000)
        await waitFor(
            () => expect(screen.getByTestId('summary.screen')).toBeTruthy(),
            {
                timeout: 3000,
            }
        )
        expect(screen.getByText('오늘 운동 끝')).toBeTruthy()
        expect(screen.getByText('목표 2개 중 2개 완료')).toBeTruthy()

        // Nothing preselected (trial #5, P11): one tap still finishes for a user who
        // felt fine, and the button says what it records.
        expect(screen.getByText('통증 없이 기록하기')).toBeTruthy()
        await fireEvent.press(screen.getByTestId('summary.save'))
        expect(await screen.findByText('초록 · 계속')).toBeTruthy()
        const [session] = await t.repos.sessions.between(
            t.clock.today(),
            t.clock.today()
        )
        expect(session?.setLogs).toHaveLength(2)
        expect(session?.setLogs.every((l) => l.countedBy === 'timer')).toBe(
            true
        )
        expect(session?.light).toBe('green')
        expect(session?.painAfter).toBe(0)
        // RPE untouched means skipped: the coach assumes one, never "6 as if answered".
        expect(session?.rpe).toBeUndefined()
        expect(session?.readiness).toEqual({ sleep: 1, fatigue: 1, pain: 0 })

        await fireEvent.press(screen.getByTestId('pain.done'))
        expect(await screen.findByText('오늘 운동을 마쳤어요')).toBeTruthy()
        expect(t.haptics.events).toContainEqual({
            kind: 'notify',
            type: 'success',
        })
    })
})
