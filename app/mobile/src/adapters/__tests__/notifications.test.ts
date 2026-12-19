import * as Notifications from 'expo-notifications'
import { ExpoNotificationScheduler } from '../notifications/expo-notification-scheduler'

jest.mock('expo-notifications', () => ({
    AndroidImportance: { HIGH: 4, DEFAULT: 3, LOW: 2 },
    SchedulableTriggerInputTypes: { DATE: 'date' },
    cancelScheduledNotificationAsync: jest.fn(async () => undefined),
    getAllScheduledNotificationsAsync: jest.fn(),
    getPermissionsAsync: jest.fn(),
    requestPermissionsAsync: jest.fn(),
    scheduleNotificationAsync: jest.fn(async () => 'id'),
    setNotificationChannelAsync: jest.fn(async () => null),
    setNotificationHandler: jest.fn(),
}))

const mocked = jest.mocked(Notifications)

describe('ExpoNotificationScheduler', () => {
    beforeEach(() => jest.clearAllMocks())

    it('cancels only the pending notifications under the prefix', async () => {
        mocked.getAllScheduledNotificationsAsync.mockResolvedValue([
            { identifier: 'yo.phase-end.0.0.work' },
            { identifier: 'yo.phase-end.0.0.rest' },
            { identifier: 'yo.action-plan.ap-1.2026-12-21' },
        ] as never)
        await new ExpoNotificationScheduler().cancelByPrefix('yo.phase-end')
        expect(
            mocked.cancelScheduledNotificationAsync.mock.calls.map((c) => c[0])
        ).toEqual(['yo.phase-end.0.0.work', 'yo.phase-end.0.0.rest'])
    })

    it('schedules at absolute instants with the application ids, asking permission once', async () => {
        mocked.getPermissionsAsync.mockResolvedValue({
            granted: false,
            canAskAgain: true,
        } as never)
        mocked.requestPermissionsAsync.mockResolvedValue({
            granted: true,
        } as never)
        const scheduler = new ExpoNotificationScheduler()
        await scheduler.schedule([
            {
                id: 'yo.phase-end.0.0.work',
                at: 1_000,
                title: '플랭크',
                body: '휴식',
            },
            {
                id: 'yo.action-plan.ap-1.2026-12-21',
                at: 2_000,
                title: '운동할 시간이에요',
                body: '거실',
            },
        ])
        await scheduler.schedule([
            { id: 'yo.phase-end.0.1.work', at: 3_000, title: 't', body: 'b' },
        ])
        expect(mocked.requestPermissionsAsync).toHaveBeenCalledTimes(1)
        expect(mocked.scheduleNotificationAsync).toHaveBeenCalledTimes(3)
        expect(
            mocked.scheduleNotificationAsync.mock.calls[0]?.[0]
        ).toMatchObject({
            identifier: 'yo.phase-end.0.0.work',
            content: { title: '플랭크', body: '휴식', sound: true },
            trigger: { type: 'date', date: 1_000, channelId: 'yo.workout' },
        })
        expect(
            mocked.scheduleNotificationAsync.mock.calls[1]?.[0]
        ).toMatchObject({
            trigger: { channelId: 'yo.reminders' },
        })
    })

    it('schedules nothing when notifications are refused', async () => {
        mocked.getPermissionsAsync.mockResolvedValue({
            granted: false,
            canAskAgain: false,
        } as never)
        await new ExpoNotificationScheduler().schedule([
            { id: 'x', at: 1, title: 't', body: 'b' },
        ])
        expect(mocked.scheduleNotificationAsync).not.toHaveBeenCalled()
    })

    it('hides set-end alerts in the foreground (the voice cue says it) but shows reminders', async () => {
        ExpoNotificationScheduler.configureForeground()
        const handler = mocked.setNotificationHandler.mock.calls[0]?.[0]
        const present = (identifier: string) =>
            handler?.handleNotification({ request: { identifier } } as never)
        await expect(present('yo.phase-end.0.0.work')).resolves.toMatchObject({
            shouldShowBanner: false,
        })
        await expect(present('yo.action-plan.x')).resolves.toMatchObject({
            shouldShowBanner: true,
        })
    })
})
