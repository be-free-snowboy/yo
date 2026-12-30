import { act, fireEvent, screen } from '@testing-library/react-native'
import { renderUi } from '../../__tests__/render'
import { UiGallery } from '../../gallery'

describe('UiGallery', () => {
    it('renders every component and its demos respond', async () => {
        jest.useFakeTimers()
        let t = 1_700_000_000_000
        await renderUi(<UiGallery clock={() => t} />)
        expect(screen.getByTestId('ui-gallery')).toBeOnTheScreen()
        for (const header of [
            'Rings',
            'Timer',
            'Counter',
            'Controls',
            'Lists',
            'Report',
            'Readiness',
            'Containers',
        ]) {
            expect(
                screen.getByRole('header', { name: header })
            ).toBeOnTheScreen()
        }

        // Counter demo.
        await fireEvent.press(
            screen.getByRole('button', { name: '한 개 더하기' })
        )
        expect(screen.getByLabelText('반복 9 / 12')).toBeOnTheScreen()
        await fireEvent.press(
            screen.getByRole('button', { name: '한 개 빼기' })
        )

        // Timer demo: long press pauses, a second long press resumes, double skips.
        const timer = screen.getByTestId('gallery-timer')
        await fireEvent(timer, 'longPress')
        await act(() => jest.advanceTimersByTime(1_300))
        expect(screen.getByText('일시정지')).toBeOnTheScreen()
        t += 2_000
        await fireEvent(timer, 'longPress')
        await act(() => jest.advanceTimersByTime(1_300))
        t += 3_000
        await fireEvent(timer, 'longPress')
        t += 200
        await fireEvent(timer, 'longPress')
        expect(screen.getAllByText('휴식').length).toBeGreaterThan(0)
        for (let i = 0; i < 2; i += 1) {
            await fireEvent(timer, 'longPress')
            t += 200
            await fireEvent(timer, 'longPress')
        }
        await fireEvent.press(
            screen.getByRole('button', { name: '타이머 다시 시작' })
        )

        // Controls and lists.
        await fireEvent.press(screen.getByRole('tab', { name: '월' }))
        await fireEvent.press(screen.getAllByLabelText('증가')[0] as never)
        await fireEvent.press(screen.getByRole('button', { name: /^12월 3일/ }))
        jest.useRealTimers()
    })
})
