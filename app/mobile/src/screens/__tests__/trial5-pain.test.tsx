import { ManualClock, seed } from '@yo/application/testing'
import { Stack } from 'expo-router'
import {
    fireEvent,
    renderRouter,
    screen,
    within,
} from 'expo-router/testing-library'
import { createTestContainer, providersFor } from '../../testing/test-container'
import { SummaryScreen } from '../workout/SummaryScreen'
import { TodayScreen } from '../today/TodayScreen'

const routes = {
    _layout: () => <Stack screenOptions={{ headerShown: false }} />,
    'today/index': TodayScreen,
    summary: SummaryScreen,
}

async function finishedPlankSession(t: ReturnType<typeof createTestContainer>) {
    const { exercises } = await seed(
        t.repos,
        [{ key: 'plank', sets: 1, seconds: 20, restSec: 15 }],
        {
            date: '2026-12-14',
            days: ['mon', 'wed'],
        }
    )
    const started = await t.app.workout.start({ cameraAvailable: false })
    if (!started.ok) throw new Error(started.error.code)
    t.clock.advance(3_000 + 20_000 + 1_000)
    const view = await t.app.workout.tick()
    if (!view.ok || !view.value.finished) throw new Error('not finished')
    return { sessionId: view.value.sessionId, plank: exercises[0]! }
}

/**
 * Trial #5 (P1, P2): the pain light as the user meets it on screen (P3). Choosing no
 * exercise after a red answer must keep the light on the whole workout, as the screen
 * says; an exercise held back for red pain is named on 오늘 instead of a "rest day".
 */
describe('trial #5 — the pain light on screen', () => {
    it('red pain, nothing chosen in "어느 운동이 아팠나요?" keeps the light on the session', async () => {
        const t = createTestContainer({
            clock: ManualClock.at('2026-12-14', '09:00'),
        })
        const { sessionId, plank } = await finishedPlankSession(t)
        await renderRouter(routes, {
            initialUrl: `/summary?sessionId=${sessionId}`,
            wrapper: providersFor(t),
        })
        const pain = await screen.findByTestId('summary.pain')
        await fireEvent.press(within(pain).getByLabelText('8'))
        expect(
            within(pain).getByLabelText('8').props.accessibilityState
        ).toEqual(expect.objectContaining({ checked: true }))
        await fireEvent.press(screen.getByTestId('summary.save'))
        expect(await screen.findByText('빨강 · 중단')).toBeTruthy()
        // The hint says: choose nothing and it applies to the whole workout.
        expect(
            screen.getByText(/고르지 않으면 오늘 운동 전체에 적용돼요/)
        ).toBeTruthy()
        await fireEvent.press(screen.getByTestId('pain.confirm'))
        await screen.findByTestId('pain.done')
        const session = await t.repos.sessions.get(sessionId)
        expect(session?.light).toBe('red')
        expect(session?.lightFor(plank.id)).toBe('red')
    })

    it('an exercise paused for red pain is named on 오늘, not shown as a rest day', async () => {
        const t = createTestContainer({
            clock: ManualClock.at('2026-12-14', '09:00'),
        })
        const { sessionId } = await finishedPlankSession(t)
        const r = await t.app.workoutSummary.execute({
            sessionId,
            painAfter: 8,
            rpe: 6,
        })
        expect(r.ok && r.value.verdict.light).toBe('red')
        t.clock.advance(2 * 86_400_000) // Wednesday, a planned day
        await renderRouter(routes, {
            initialUrl: '/today',
            wrapper: providersFor(t),
        })
        await screen.findByTestId('today.screen')
        expect(screen.queryByText('오늘은 쉬는 날이에요')).toBeNull()
        expect(screen.getByText('통증 때문에 오늘은 쉬어요')).toBeTruthy()
        expect(screen.getByTestId('today.painPaused')).toBeTruthy()
        expect(
            screen.getByText(/통증 때문에 이번 주는 쉬어요 · 플랭크/)
        ).toBeTruthy()
    })
})
