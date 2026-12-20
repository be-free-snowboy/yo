import { act, fireEvent, screen } from '@testing-library/react-native'
import { renderUi } from '../../__tests__/render'
import { CircularTimer, DEFAULT_TIMER_LABELS } from '../timer'

const T0 = 1_700_000_000_000

describe('CircularTimer', () => {
    it('derives the displayed seconds from endsAt and now', async () => {
        await renderUi(
            <CircularTimer
                phase="work"
                endsAt={T0 + 30_000}
                durationMs={30_000}
                now={T0 + 0}
                title="플랭크"
                caption="세트 2/3"
                size={300}
                testID="timer"
            />
        )
        const timer = screen.getByRole('timer')
        expect(timer).toHaveAccessibleName('플랭크, 운동, 세트 2/3')
        expect(timer).toHaveAccessibilityValue({ text: '남은 시간 30초' })
        expect(screen.getByTestId('timer-seconds')).toHaveTextContent('30')
    })

    it('rerenders from a new now without accumulating', async () => {
        const { rerender, haptics } = await renderUi(
            <CircularTimer
                phase="rest"
                endsAt={T0 + 90_000}
                durationMs={90_000}
                now={T0}
                size={300}
                testID="timer"
            />
        )
        expect(screen.getByTestId('timer-seconds')).toHaveTextContent('1:30')
        await rerender(
            <CircularTimer
                phase="rest"
                endsAt={T0 + 90_000}
                durationMs={90_000}
                now={T0 + 87_400}
                size={300}
                testID="timer"
            />
        )
        expect(screen.getByTestId('timer-seconds')).toHaveTextContent('3')
        expect(screen.getByText('휴식')).toBeOnTheScreen()
        // Final countdown ticks a rigid impact.
        expect(haptics.events).toEqual([{ kind: 'impact', style: 'rigid' }])
        await rerender(
            <CircularTimer
                phase="rest"
                endsAt={T0 + 90_000}
                durationMs={90_000}
                now={T0 + 100_000}
                size={300}
                testID="timer"
            />
        )
        expect(screen.getByTestId('timer-seconds')).toHaveTextContent('0')
    })

    it('can skip the countdown haptic and works with Reduce Motion', async () => {
        const { haptics } = await renderUi(
            <CircularTimer
                phase="prepare"
                endsAt={T0 + 2_000}
                durationMs={3_000}
                now={T0}
                hapticCountdown={false}
                size={200}
            />,
            { reduceMotion: true }
        )
        expect(screen.getByText('준비')).toBeOnTheScreen()
        expect(haptics.events).toEqual([])
    })

    it('freezes while paused', async () => {
        await renderUi(
            <CircularTimer
                phase="work"
                endsAt={T0}
                durationMs={40_000}
                now={T0 + 50_000}
                paused={{ remainingMs: 12_300 }}
                size={300}
                testID="timer"
            />
        )
        expect(screen.getByTestId('timer-seconds')).toHaveTextContent('13')
        expect(screen.getByText(DEFAULT_TIMER_LABELS.paused)).toBeOnTheScreen()
    })

    it('follows its own clock when uncontrolled', async () => {
        jest.useFakeTimers()
        let t = T0
        await renderUi(
            <CircularTimer
                phase="work"
                endsAt={T0 + 5_000}
                durationMs={5_000}
                clock={() => t}
                size={300}
                testID="timer"
            />
        )
        expect(screen.getByTestId('timer-seconds')).toHaveTextContent('5')
        t = T0 + 1_008
        await act(() => jest.advanceTimersByTime(1_008))
        expect(screen.getByTestId('timer-seconds')).toHaveTextContent('4')
        jest.useRealTimers()
    })

    it('toggles on long press anywhere and skips on a double long press', async () => {
        jest.useFakeTimers()
        let t = T0
        const onLongPress = jest.fn()
        const onDoubleLongPress = jest.fn()
        await renderUi(
            <CircularTimer
                phase="work"
                endsAt={T0 + 30_000}
                durationMs={30_000}
                now={T0}
                clock={() => t}
                onLongPress={onLongPress}
                onDoubleLongPress={onDoubleLongPress}
                size={300}
            />
        )
        const timer = screen.getByRole('timer')
        await fireEvent(timer, 'longPress')
        await act(() => jest.advanceTimersByTime(1_300))
        expect(onLongPress).toHaveBeenCalledTimes(1)
        t += 5_000
        await fireEvent(timer, 'longPress')
        t += 700
        await fireEvent(timer, 'longPress')
        expect(onDoubleLongPress).toHaveBeenCalledTimes(1)
        expect(onLongPress).toHaveBeenCalledTimes(1)
        jest.useRealTimers()
    })

    it('exposes pause and skip as accessibility actions', async () => {
        const onLongPress = jest.fn()
        const onDoubleLongPress = jest.fn()
        await renderUi(
            <CircularTimer
                phase="work"
                endsAt={T0 + 30_000}
                durationMs={30_000}
                now={T0}
                onLongPress={onLongPress}
                onDoubleLongPress={onDoubleLongPress}
                size={300}
            />
        )
        const timer = screen.getByRole('timer')
        await fireEvent(timer, 'accessibilityAction', {
            nativeEvent: { actionName: 'magicTap' },
        })
        await fireEvent(timer, 'accessibilityAction', {
            nativeEvent: { actionName: 'skip' },
        })
        await fireEvent(timer, 'accessibilityAction', {
            nativeEvent: { actionName: 'other' },
        })
        expect(onLongPress).toHaveBeenCalledTimes(1)
        expect(onDoubleLongPress).toHaveBeenCalledTimes(1)
    })

    it('sizes itself from the window by default', async () => {
        await renderUi(
            <CircularTimer
                phase="work"
                endsAt={T0 + 1_000}
                durationMs={1_000}
                now={T0}
            />
        )
        expect(screen.getByRole('timer')).toBeOnTheScreen()
    })
})
