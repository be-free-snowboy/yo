import { act, renderHook } from '@testing-library/react-native'
import { AppState } from 'react-native'
import { LongPressSequencer } from '../LongPressSequencer'
import { useCountdownNow } from '../useCountdownNow'
import { useLongPressGesture } from '../useLongPressGesture'

describe('LongPressSequencer', () => {
    it('pairs two long presses inside the window', () => {
        const s = new LongPressSequencer(1000)
        expect(s.register(0)).toBe('pending')
        expect(s.register(900)).toBe('double')
        expect(s.register(950)).toBe('pending')
    })

    it('starts a new sequence after the window', () => {
        const s = new LongPressSequencer(1000)
        s.register(0)
        expect(s.register(1500)).toBe('pending')
        s.reset()
        expect(s.register(1600)).toBe('pending')
    })

    it('rejects a non-positive window', () => {
        expect(() => new LongPressSequencer(0)).toThrow(RangeError)
    })
})

describe('useLongPressGesture', () => {
    beforeEach(() => jest.useFakeTimers())
    afterEach(() => jest.useRealTimers())

    it('fires a single long press immediately without a double handler', async () => {
        const onLongPress = jest.fn()
        const { result } = await renderHook(() =>
            useLongPressGesture({ onLongPress, windowMs: 1000 })
        )
        result.current()
        expect(onLongPress).toHaveBeenCalledTimes(1)
    })

    it('defers the single press and resolves it after the window', async () => {
        let t = 0
        const onLongPress = jest.fn()
        const onDoubleLongPress = jest.fn()
        const { result } = await renderHook(() =>
            useLongPressGesture({
                onLongPress,
                onDoubleLongPress,
                windowMs: 1000,
                clock: () => t,
            })
        )
        result.current()
        expect(onLongPress).not.toHaveBeenCalled()
        await act(() => jest.advanceTimersByTime(1000))
        expect(onLongPress).toHaveBeenCalledTimes(1)
        expect(onDoubleLongPress).not.toHaveBeenCalled()
        t = 5000
        result.current()
        t = 5600
        result.current()
        expect(onDoubleLongPress).toHaveBeenCalledTimes(1)
        await act(() => jest.advanceTimersByTime(2000))
        expect(onLongPress).toHaveBeenCalledTimes(1)
    })

    it('clears a pending press on unmount', async () => {
        const onLongPress = jest.fn()
        const { result, unmount } = await renderHook(() =>
            useLongPressGesture({
                onLongPress,
                onDoubleLongPress: jest.fn(),
                windowMs: 500,
            })
        )
        result.current()
        await unmount()
        jest.advanceTimersByTime(1000)
        expect(onLongPress).not.toHaveBeenCalled()
    })
})

describe('useCountdownNow', () => {
    beforeEach(() => jest.useFakeTimers())
    afterEach(() => jest.useRealTimers())

    it('re-renders on second boundaries from the injected clock', async () => {
        let t = 1_000_000
        const clock = () => t
        const endsAt = t + 2_500
        const { result } = await renderHook(() =>
            useCountdownNow(endsAt, true, clock)
        )
        expect(result.current).toBe(1_000_000)
        t += 508
        await act(() => jest.advanceTimersByTime(508))
        expect(result.current).toBe(1_000_508)
        t += 1000
        await act(() => jest.advanceTimersByTime(1000))
        expect(result.current).toBe(1_001_508)
    })

    it('resynchronises when the app becomes active', async () => {
        let t = 0
        const listeners: ((s: string) => void)[] = []
        const original = AppState.addEventListener
        AppState.addEventListener = ((
            _type: string,
            listener: (s: string) => void
        ) => {
            listeners.push(listener)
            return { remove: jest.fn() }
        }) as never
        const { result } = await renderHook(() =>
            useCountdownNow(60_000, true, () => t)
        )
        t = 45_000 // the phone was locked for 45 s
        await act(() => listeners.forEach((l) => l('active')))
        expect(result.current).toBe(45_000)
        await act(() => listeners.forEach((l) => l('background')))
        expect(result.current).toBe(45_000)
        AppState.addEventListener = original
    })

    it('does not tick while inactive', async () => {
        let t = 10
        const { result } = await renderHook(() =>
            useCountdownNow(5_000, false, () => t)
        )
        t = 3_000
        await act(() => jest.advanceTimersByTime(3_000))
        expect(result.current).toBe(10)
    })

    it('stops scheduling once time is up', async () => {
        let t = 9_000
        const { result } = await renderHook(() =>
            useCountdownNow(5_000, true, () => t)
        )
        expect(result.current).toBe(9_000)
        t = 20_000
        await act(() => jest.advanceTimersByTime(10_000))
        expect(result.current).toBe(9_000)
    })
})
