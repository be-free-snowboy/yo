import {
    fireEvent,
    renderRouter,
    screen,
    waitFor,
} from 'expo-router/testing-library'
import { Stack } from 'expo-router'
import { ko } from '../../copy/ko'
import { createTestContainer, providersFor } from '../../testing/test-container'
import { OnboardingScreen } from '../onboarding/OnboardingScreen'
import { TodayScreen } from '../today/TodayScreen'

const routes = {
    _layout: () => <Stack screenOptions={{ headerShown: false }} />,
    'today/index': TodayScreen,
    onboarding: OnboardingScreen,
}

describe('처음 시작 → 오늘', () => {
    it('sends a new user to onboarding and lands on today with the first week', async () => {
        const t = createTestContainer()
        await renderRouter(routes, {
            initialUrl: '/today',
            wrapper: providersFor(t),
        })

        expect(await screen.findByText(/헬스장 없이도/)).toBeTruthy()
        await fireEvent.press(screen.getByText('시작하기'))

        // Goal (one answer) — 다음 stays disabled until chosen.
        expect(screen.getByText('목적이 무엇인가요?')).toBeTruthy()
        await fireEvent.press(screen.getByText('체력'))
        await fireEvent.press(screen.getByText('다음'))

        await fireEvent.press(screen.getByLabelText('월, 월요일'))
        await fireEvent.press(screen.getByLabelText('수, 수요일'))
        await fireEvent.press(screen.getByLabelText('금, 금요일'))
        await fireEvent.press(screen.getByText('다음'))

        await fireEvent.press(screen.getByText('스텝박스'))
        await fireEvent.press(screen.getByText('매트'))
        await fireEvent.press(screen.getByText('다음'))
        await fireEvent.press(screen.getByText('다음'))

        expect(screen.getByText('안전 안내')).toBeTruthy()
        await fireEvent.press(screen.getByText('첫 주 플랜 만들기'))

        await waitFor(() =>
            expect(screen.getByTestId('today.screen')).toBeTruthy()
        )
        const profile = await t.repos.profile.get()
        expect(profile?.availableDays).toEqual(['mon', 'wed', 'fri'])
        expect(profile?.equipment).toEqual(['stepBox', 'mat'])
        expect(profile?.timeZone).toBe('Asia/Seoul')
        // Friday 2026-12-18 is an available day: the first week starts today.
        expect(await screen.findByText('오늘 할 운동')).toBeTruthy()
        expect(screen.getByText('스텝업')).toBeTruthy()
        expect(screen.getByTestId('today.start')).toBeTruthy()
    })

    it('holds the plan button until a rehabilitation user accepts the notice', async () => {
        const t = createTestContainer()
        await renderRouter(routes, {
            initialUrl: '/onboarding',
            wrapper: providersFor(t),
        })
        await fireEvent.press(await screen.findByText('시작하기'))
        await fireEvent.press(screen.getByText('재활'))
        await fireEvent.press(screen.getByText('다음'))
        await fireEvent.press(screen.getByLabelText('화, 화요일'))
        await fireEvent.press(screen.getByText('다음'))
        await fireEvent.press(screen.getByText('다음'))
        await fireEvent.press(screen.getByText('다음'))
        await fireEvent.press(screen.getByText('첫 주 플랜 만들기'))

        // Disabled: the tap does nothing, and nothing is saved.
        expect(
            screen.getByText(ko.onboarding.notice).props.numberOfLines
        ).toBeUndefined()
        expect(screen.getByTestId('onboarding.create')).toBeDisabled()
        expect(await t.repos.profile.get()).toBeUndefined()

        await fireEvent.press(screen.getByText('이해했어요'))
        await fireEvent.press(screen.getByText('첫 주 플랜 만들기'))
        await waitFor(async () =>
            expect((await t.repos.profile.get())?.goal).toBe('rehab')
        )
    })
})
