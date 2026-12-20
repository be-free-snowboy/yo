import { act, fireEvent, render, screen } from '@testing-library/react-native'
import { ThemeProvider } from '@yo/ui'
import { Pressable, Text } from 'react-native'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { NotificationProvider, useNotification } from '../Notifications'

const LONG_NOTICE = `yo-backup-${'filename-'.repeat(30)}.json 파일을 만들었어요`

function Triggers() {
    const show = useNotification()
    return (
        <>
            <Pressable onPress={() => show(LONG_NOTICE)}>
                <Text>내보내기</Text>
            </Pressable>
            <Pressable onPress={() => show('백업을 가져왔어요')}>
                <Text>가져오기</Text>
            </Pressable>
        </>
    )
}

function renderNotifications(reduceMotion: boolean) {
    return render(
        <SafeAreaProvider
            initialMetrics={{
                frame: { x: 0, y: 0, width: 320, height: 568 },
                insets: { top: 20, left: 12, right: 8, bottom: 24 },
            }}
        >
            <ThemeProvider reduceMotion={reduceMotion}>
                <NotificationProvider>
                    <Triggers />
                </NotificationProvider>
            </ThemeProvider>
        </SafeAreaProvider>
    )
}

describe('in-app notifications', () => {
    beforeEach(() => jest.useFakeTimers())
    afterEach(() => jest.useRealTimers())

    it('uses the window insets and replaces the previous expiry timer', async () => {
        await renderNotifications(true)
        await fireEvent.press(screen.getByText('내보내기'))
        expect(screen.getByTestId('notification.viewport')).toHaveStyle({
            position: 'absolute',
            top: 80,
            left: 28,
            right: 24,
            bottom: 40,
        })
        expect(screen.getByTestId('notification.viewport')).toHaveProp(
            'pointerEvents',
            'box-none'
        )
        expect(screen.getByTestId('notification')).toHaveStyle({
            width: '100%',
            maxHeight: '100%',
        })
        expect(screen.getByText(LONG_NOTICE)).toHaveStyle({
            flex: 1,
            minWidth: 0,
        })

        await act(() => jest.advanceTimersByTime(4000))
        await fireEvent.press(screen.getByText('가져오기'))
        expect(screen.queryByText(LONG_NOTICE)).toBeNull()
        await act(() => jest.advanceTimersByTime(500))
        expect(screen.getByText('백업을 가져왔어요')).toBeOnTheScreen()
        await act(() => jest.advanceTimersByTime(4000))
        expect(screen.queryByTestId('notification')).toBeNull()
    })

    it('finishes the exit animation and keeps a replacement shown during exit', async () => {
        await renderNotifications(false)
        await fireEvent.press(screen.getByText('내보내기'))
        await act(() => jest.advanceTimersByTime(200))
        await fireEvent.press(screen.getByRole('button', { name: '알림 닫기' }))
        expect(
            screen.getByTestId('notification', { includeHiddenElements: true })
        ).toHaveProp('pointerEvents', 'none')

        await fireEvent.press(screen.getByText('가져오기'))
        await act(() => jest.advanceTimersByTime(300))
        expect(screen.getByText('백업을 가져왔어요')).toBeOnTheScreen()
        await fireEvent.press(screen.getByRole('button', { name: '알림 닫기' }))
        await act(() => jest.advanceTimersByTime(300))
        expect(
            screen.queryByTestId('notification', {
                includeHiddenElements: true,
            })
        ).toBeNull()
    })
})
