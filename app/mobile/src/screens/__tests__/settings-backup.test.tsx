import { ManualClock, seed } from '@yo/application/testing'
import { Slot } from 'expo-router'
import {
    fireEvent,
    renderRouter,
    screen,
    waitFor,
    within,
} from 'expo-router/testing-library'
import { Alert, type AlertButton } from 'react-native'
import { createTestContainer, providersFor } from '../../testing/test-container'
import { AiConnectionScreen } from '../settings/AiConnectionScreen'
import { BackupScreen } from '../settings/BackupScreen'
import { SettingsScreen } from '../settings/SettingsScreen'

const routes = {
    _layout: () => <Slot />,
    'settings/index': SettingsScreen,
    'settings/backup': BackupScreen,
    'settings/ai': AiConnectionScreen,
}

/** Confirms the destructive button of the next native alert. */
function confirmAlerts() {
    return jest
        .spyOn(Alert, 'alert')
        .mockImplementation((_title, _message, buttons?: AlertButton[]) => {
            buttons?.find((b) => b.style === 'destructive')?.onPress?.()
        })
}

async function settingsApp() {
    const t = createTestContainer()
    await seed(t.repos, [{ key: 'plank', sets: 2, seconds: 30 }])
    await renderRouter(routes, {
        initialUrl: '/settings',
        wrapper: providersFor(t),
    })
    expect(await screen.findByTestId('settings.screen')).toBeTruthy()
    return t
}

describe('설정', () => {
    afterEach(() => jest.restoreAllMocks())

    it('turns voice coaching off and shows the storage status', async () => {
        const t = await settingsApp()
        expect(screen.getByText('12.5GB 남음')).toBeTruthy()
        await fireEvent(
            screen.getByLabelText('음성 안내'),
            'valueChange',
            false
        )
        await waitFor(async () =>
            expect((await t.repos.profile.get())?.voiceEnabled).toBe(false)
        )
    })

    it('shows which days are saved as preferences and which days are confirmed', async () => {
        const t = createTestContainer({
            clock: ManualClock.at('2026-12-20', '18:00'),
        })
        await seed(t.repos, [{ key: 'plank', sets: 1, seconds: 20 }], {
            date: '2026-12-21',
            days: ['mon', 'tue', 'wed'],
        })
        await renderRouter(routes, {
            initialUrl: '/settings',
            wrapper: providersFor(t),
        })
        expect(
            await screen.findByText(/새 플랜을 만들 때 이 요일 중/)
        ).toBeTruthy()
        await fireEvent.press(screen.getByLabelText('목, 목요일'))
        await waitFor(async () =>
            expect((await t.repos.profile.get())?.availableDays).toContain(
                'thu'
            )
        )
        expect(
            await screen.findByRole('checkbox', {
                name: '목, 목요일',
                checked: true,
            })
        ).toBeTruthy()
        expect(screen.getByText('12월 21일 시작 · 월·화·수')).toBeTruthy()
    })

    it('moves an upcoming workout without editing the available weekdays', async () => {
        const t = createTestContainer({
            clock: ManualClock.at('2026-12-20', '18:00'),
        })
        const { profile } = await seed(t.repos, [{ key: 'plank', sets: 1 }], {
            date: '2026-12-21',
            days: ['mon', 'tue', 'wed'],
        })
        await renderRouter(routes, {
            initialUrl: '/settings',
            wrapper: providersFor(t),
        })
        await fireEvent.press(
            await screen.findByRole('button', { name: '운동일 옮기기' })
        )
        await fireEvent.press(await screen.findByLabelText('12월 21일, 월요일'))
        await fireEvent.press(screen.getByLabelText('12월 24일, 목요일'))
        await fireEvent.press(
            screen.getByRole('button', { name: '운동일 변경 저장' })
        )

        expect(
            await screen.findByText('12월 21일 시작 · 화·수·목')
        ).toBeTruthy()
        expect(
            screen.getByText('운동일을 12월 24일 목요일로 옮겼어요.')
        ).toBeTruthy()
        expect((await t.repos.profile.get())?.availableDays).toEqual(
            profile.availableDays
        )
    })

    it('exports a backup through the share sheet and restores one after confirmation', async () => {
        const t = await settingsApp()
        await fireEvent.press(screen.getByText('백업 내보내기/가져오기'))
        expect(await screen.findByTestId('backup.screen')).toBeTruthy()

        await fireEvent.press(screen.getByTestId('backup.export'))
        expect(
            await screen.findByText(
                'yo-backup-2026-12-18.json 파일을 만들었어요'
            )
        ).toBeTruthy()
        expect(
            within(screen.getByTestId('backup.screen')).queryByText(
                /파일을 만들었어요/
            )
        ).toBeNull()
        await fireEvent.press(screen.getByRole('button', { name: '알림 닫기' }))
        expect(screen.queryByText(/파일을 만들었어요/)).toBeNull()
        expect(t.backupFiles.shared.map((f) => f.fileName)).toEqual([
            'yo-backup-2026-12-18.json',
        ])
        expect(t.haptics.events).toContainEqual({
            kind: 'notify',
            type: 'success',
        })

        // Cancelled picker: a stable error, nothing replaced.
        confirmAlerts()
        await fireEvent.press(screen.getByTestId('backup.import'))
        expect(await screen.findByText('파일을 고르지 않았어요.')).toBeTruthy()
        expect(
            within(screen.getByTestId('notification')).getByText(
                '파일을 고르지 않았어요.'
            )
        ).toBeOnTheScreen()
        expect(
            within(screen.getByTestId('backup.screen')).queryByText(
                '파일을 고르지 않았어요.'
            )
        ).toBeNull()
        expect(screen.getByText('backup.cancelled')).toBeTruthy()

        t.backupFiles.nextPick = '{"format":"yo-backup","version":2}'
        await fireEvent.press(screen.getByTestId('backup.import'))
        expect(
            await screen.findByText(
                '백업을 가져왔어요. AI는 다시 연결해 주세요.'
            )
        ).toBeTruthy()
        expect(
            within(screen.getByTestId('backup.screen')).queryByText(
                /백업을 가져왔어요/
            )
        ).toBeNull()
        expect(t.backupStore).toMatchObject({
            restored: '{"format":"yo-backup","version":2}',
        })
    })

    it('stores an API key in the secure store only and shows the connection', async () => {
        const t = await settingsApp()
        expect(screen.getByText('연결 안 됨')).toBeTruthy()
        await fireEvent.press(screen.getByText('AI 연결'))
        expect(await screen.findByTestId('ai.screen')).toBeTruthy()

        await fireEvent.changeText(screen.getByTestId('ai.key'), 'short')
        await fireEvent.press(screen.getByTestId('ai.save'))
        expect(
            await screen.findByText(
                'API 키 형식이 아닌 것 같아요. 다시 확인해 주세요.'
            )
        ).toBeTruthy()

        await fireEvent.changeText(
            screen.getByTestId('ai.key'),
            'sk-ant-test-key-123456'
        )
        await fireEvent.press(screen.getByTestId('ai.save'))
        expect(await screen.findByTestId('ai.connected')).toBeTruthy()
        expect(screen.getByText('Anthropic · claude-opus-5-5')).toBeTruthy()
        expect(t.secrets.values.get('anthropic.api_key')).toBe(
            'sk-ant-test-key-123456'
        )
        expect(await t.repos.settings.get('ai.provider')).toBe('anthropic')
        // The key never reaches settings (invariant 1).
        expect(await t.repos.settings.get('anthropic.api_key')).toBeUndefined()

        await fireEvent.press(screen.getByTestId('ai.disconnect'))
        await waitFor(() => expect(t.secrets.values.size).toBe(0))
    })
})
