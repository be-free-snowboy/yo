import { act, fireEvent, render, screen } from '@testing-library/react-native'
import { ThemeProvider } from '@yo/ui'
import { setNotificationHandler, type Notification } from 'expo-notifications'
import { useEffect, useRef } from 'react'
import { Pressable, Text } from 'react-native'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { subscribeToForegroundNotifications } from '../../adapters/notifications/foreground-notifications'
import { NotificationProvider, useNotification } from '../Notifications'

jest.mock('expo-notifications', () => ({ setNotificationHandler: jest.fn() }))

const LONG_NOTICE = `yo-backup-${'filename-'.repeat(30)}.json 파일을 만들었어요`
const TRACKING_NOTICE = '화면 안으로 들어와 주세요'
const handler = jest.mocked(setNotificationHandler)

function Triggers() {
    const show = useNotification()
    const dismissStatus = useRef<() => void>(undefined)
    useEffect(() => subscribeToForegroundNotifications(show), [show])
    return (
        <>
            <Pressable
                onPress={() => show({ message: LONG_NOTICE, tone: 'success' })}
            >
                <Text>내보내기</Text>
            </Pressable>
            <Pressable
                onPress={() =>
                    show({ message: '백업을 가져왔어요', tone: 'success' })
                }
            >
                <Text>가져오기</Text>
            </Pressable>
            <Pressable
                onPress={() => {
                    dismissStatus.current = show(
                        { message: TRACKING_NOTICE, tone: 'warning' },
                        'while-focused'
                    )
                }}
            >
                <Text>화면 이탈</Text>
            </Pressable>
            <Pressable onPress={() => dismissStatus.current?.()}>
                <Text>화면 복귀</Text>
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
    beforeEach(() => {
        handler.mockClear()
        jest.useFakeTimers()
    })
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
        expect(screen.getByTestId('notification.content')).toHaveStyle({
            flex: 1,
            minWidth: 0,
        })
        expect(screen.getByText(LONG_NOTICE)).toHaveProp('numberOfLines', 3)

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

    it('interrupts a live status with a foreground reminder and restores the current status', async () => {
        const mounted = await renderNotifications(true)
        await fireEvent.press(screen.getByText('화면 이탈'))
        await act(() => jest.advanceTimersByTime(9000))
        expect(screen.getByText(TRACKING_NOTICE)).toBeOnTheScreen()

        const receive = handler.mock.lastCall?.[0]?.handleNotification
        expect(receive).toBeDefined()
        const deliver = (identifier: string) =>
            receive?.({
                request: {
                    identifier,
                    content: {
                        title: '운동할 시간이에요',
                        body: '거실',
                        sound: 'default',
                    },
                },
            } as Notification)

        await act(async () => {
            await expect(
                deliver('yo.phase-end.0.0.work')
            ).resolves.toMatchObject({
                shouldShowBanner: false,
                shouldShowList: false,
            })
            await expect(deliver('yo.live-activity')).resolves.toMatchObject({
                shouldShowBanner: false,
                shouldShowList: true,
            })
        })
        expect(screen.queryByText('운동할 시간이에요')).toBeNull()
        await act(async () => {
            await expect(
                deliver('yo.action-plan.ap-1.2026-12-21')
            ).resolves.toEqual({
                shouldShowBanner: false,
                shouldShowList: false,
                shouldPlaySound: true,
                shouldSetBadge: false,
            })
        })
        expect(screen.getByText('운동할 시간이에요')).toBeOnTheScreen()
        expect(screen.getByText('거실')).toBeOnTheScreen()
        expect(screen.queryByText(TRACKING_NOTICE)).toBeNull()
        await act(() => jest.advanceTimersByTime(4500))
        expect(screen.getByText(TRACKING_NOTICE)).toBeOnTheScreen()
        await fireEvent.press(screen.getByText('화면 복귀'))
        expect(screen.queryByTestId('notification')).toBeNull()

        await mounted.unmount()
        expect(handler).toHaveBeenLastCalledWith(null)
    })
})
