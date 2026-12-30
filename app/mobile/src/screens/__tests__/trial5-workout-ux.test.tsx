import { seed } from '@yo/application/testing'
import { StepUp, SyntheticPoseStream } from '@yo/motion/testing'
import {
    ScriptedCameraPermission,
    defaultCameraPermission,
} from '@yo/pose-native/core'
import { Stack } from 'expo-router'
import {
    act,
    fireEvent,
    renderRouter,
    screen,
    waitFor,
    within,
} from 'expo-router/testing-library'
import { StyleSheet } from 'react-native'
import {
    createTestContainer,
    providersFor,
    type TestContainer,
} from '../../testing/test-container'
import { TodayScreen } from '../today/TodayScreen'
import { SummaryScreen } from '../workout/SummaryScreen'
import { WorkoutScreen } from '../workout/WorkoutScreen'

const routes = {
    _layout: () => <Stack screenOptions={{ headerShown: false }} />,
    'today/index': TodayScreen,
    workout: WorkoutScreen,
    summary: SummaryScreen,
}

const open = (t: TestContainer) =>
    renderRouter(routes, { initialUrl: '/today', wrapper: providersFor(t) })

/** A calibrated step-up counted by the camera; started with the 5-minute button. */
async function cameraWorkout(reps = 10) {
    const t = createTestContainer()
    t.device.cameraAvailable = true
    await seed(t.repos, [{ key: 'step-up', sets: 1, reps }])
    await open(t)
    await fireEvent.press(await screen.findByTestId('today.minimum'))
    return t
}

/** Frames from a live camera: the clock moves with them. */
async function feed(t: TestContainer, frames: { timestampMs: number }[]) {
    await act(async () => {
        for (const frame of frames) {
            t.clock.set(frame.timestampMs)
            t.pose.emit([frame as never])
        }
    })
}

/**
 * Lets the run screen's 250 ms tick run once and settle (renderRouter installs fake
 * timers; the tick's state update arrives after a few promise hops).
 */
async function runTicks() {
    await act(async () => {
        jest.advanceTimersByTime(300)
        for (let i = 0; i < 20; i++) await Promise.resolve()
    })
}

const flatStyle = (testID: string) =>
    StyleSheet.flatten(screen.getByTestId(testID).props.style) as {
        width?: number
        height?: number
        minHeight?: number
    }

describe('trial #5 P8 — a rep the camera did not count', () => {
    it('shows a missed rep above the workout, and +1 clears it', async () => {
        const t = await cameraWorkout()
        expect(await screen.findByTestId('workout.camera')).toBeTruthy()
        const t0 = t.clock.now()
        await feed(
            t,
            new SyntheticPoseStream(new StepUp(0.2), { seed: 11 })
                .still(2500)
                .reps(2, 2000)
                .reps(1, 500)
                .still(300)
                .frames(t0)
        )
        expect(
            await screen.findByText('세지 않은 1회가 있어요 · 맞으면 +1')
        ).toBeTruthy()
        expect(
            within(screen.getByTestId('notification')).getByText(
                '세지 않은 1회가 있어요 · 맞으면 +1'
            )
        ).toBeOnTheScreen()
        expect(
            within(screen.getByTestId('workout.camera')).queryByText(
                '세지 않은 1회가 있어요 · 맞으면 +1'
            )
        ).toBeNull()
        await fireEvent.press(screen.getByLabelText('1회 더하기'))
        await waitFor(() =>
            expect(screen.queryByText(/세지 않은 1회/)).toBeNull()
        )
        expect(t.app.workout.view()?.count).toBe(3)
    })

    it('lets the notice go after about 4 s', async () => {
        const t = await cameraWorkout()
        await screen.findByTestId('workout.camera')
        await feed(
            t,
            new SyntheticPoseStream(new StepUp(0.2), { seed: 11 })
                .still(2500)
                .reps(2, 2000)
                .reps(1, 500)
                .still(300)
                .frames(t.clock.now())
        )
        expect(await screen.findByText(/세지 않은 1회/)).toBeTruthy()
        t.clock.advance(3_000)
        await runTicks()
        expect(screen.getByText(/세지 않은 1회/)).toBeTruthy()
        t.clock.advance(1_000)
        await runTicks()
        expect(screen.queryByText(/세지 않은 1회/)).toBeNull()
    })
})

it('shows repeated runtime failures once without moving the camera controls', async () => {
    const t = await cameraWorkout()
    await screen.findByTestId('workout.camera')
    jest.spyOn(t.app.workout, 'tick').mockRejectedValue(
        new Error('timing failed')
    )

    await runTicks()
    expect(
        within(screen.getByTestId('notification')).getByText('app.unexpected')
    ).toBeOnTheScreen()
    expect(
        within(screen.getByTestId('workout.camera')).queryByText(
            'app.unexpected'
        )
    ).toBeNull()
    expect(screen.getByTestId('workout.complete')).toBeOnTheScreen()

    for (let i = 0; i < 16; i++) await runTicks()
    expect(screen.queryByText('app.unexpected')).toBeNull()
    // What the coach shows stays in its own place under the count.
    expect(screen.getByTestId('workout.coach')).toHaveTextContent(
        '카메라를 켜는 중'
    )
    expect(screen.getByTestId('workout.complete')).toBeOnTheScreen()
})

describe('trial #5 P9 — camera access asked in front of the run screen', () => {
    it('a never-asked permission pauses the set and asks; allowing resumes the camera set', async () => {
        const driver = new ScriptedCameraPermission('notDetermined', 'granted')
        defaultCameraPermission.install(driver)
        const t = await cameraWorkout()

        expect(
            await screen.findByTestId('workout.cameraPermission')
        ).toBeTruthy()
        expect(screen.getByText('카메라 권한이 필요해요')).toBeTruthy()
        // In front of, not behind, the counter.
        expect(screen.queryByTestId('workout.camera')).toBeNull()
        await waitFor(() => expect(t.app.workout.view()?.phase).toBe('paused'))
        expect(t.pose.running).toBe(false)
        expect(flatStyle('workout.cameraPermission.allow').minHeight).toBe(64)

        await fireEvent.press(screen.getByText('카메라 허용'))
        expect(driver.requests).toBe(1)
        expect(await screen.findByTestId('workout.camera')).toBeTruthy()
        await waitFor(() => expect(t.app.workout.view()?.phase).toBe('work'))
        expect(t.pose.running).toBe(true)
        expect(screen.queryByTestId('workout.cameraPermission')).toBeNull()
    })

    it('refused: Settings or tap counting, and the counter says why it counts by taps', async () => {
        defaultCameraPermission.install(
            new ScriptedCameraPermission('notDetermined', 'denied')
        )
        const t = await cameraWorkout(2)
        await fireEvent.press(await screen.findByText('카메라 허용'))
        expect(await screen.findByText('설정에서 허용하기')).toBeTruthy()

        await fireEvent.press(
            screen.getByTestId('workout.cameraPermission.byHand')
        )
        expect(await screen.findByTestId('workout.tap')).toBeTruthy()
        expect(screen.getByText('카메라 권한이 없어 탭으로 세요')).toBeTruthy()
        expect(screen.queryByText(/카메라 카운트가 불안정해요/)).toBeNull()
        await waitFor(() => expect(t.app.workout.view()?.phase).toBe('work'))

        await fireEvent.press(screen.getByTestId('workout.tap'))
        await fireEvent.press(screen.getByTestId('workout.tap'))
        await waitFor(() =>
            expect(screen.getByTestId('summary.screen')).toBeTruthy()
        )
        const [session] = await t.repos.sessions.between(
            t.clock.today(),
            t.clock.today()
        )
        expect(session?.setLogs[0]).toMatchObject({
            achieved: 2,
            countedBy: 'manual',
        })
    })
})

describe('trial #5 P10 — the voice toggle on both run screens', () => {
    it('is a 64-pt toggle on the timer and on the count screen, for this workout only', async () => {
        const t = createTestContainer()
        await seed(t.repos, [
            { key: 'plank', sets: 1, seconds: 30, restSec: 15 },
            { key: 'step-up', sets: 1, reps: 3, template: 'starter' },
        ])
        await open(t)
        await fireEvent.press(await screen.findByTestId('today.minimum'))
        expect(await screen.findByTestId('workout.timer')).toBeTruthy()

        const toggle = () => screen.getByTestId('workout.voice')
        expect(flatStyle('workout.voice')).toMatchObject({
            width: 64,
            height: 64,
        })
        expect(toggle().props.accessibilityLabel).toBe('음성 켜짐')
        expect(t.audio.scheduled.length).toBeGreaterThan(0)

        await fireEvent.press(toggle())
        await waitFor(() =>
            expect(toggle().props.accessibilityLabel).toBe('음성 꺼짐')
        )
        expect(t.audio.scheduled).toEqual([])

        await fireEvent.press(toggle())
        await waitFor(() =>
            expect(toggle().props.accessibilityLabel).toBe('음성 켜짐')
        )
        expect(t.audio.scheduled.length).toBeGreaterThan(0)

        // Skip to the hand-counted step-up: the same toggle, in the same place.
        await fireEvent.press(screen.getByTestId('workout.skip'))
        await fireEvent.press(screen.getByTestId('workout.skip'))
        await fireEvent.press(screen.getByTestId('workout.skip'))
        expect(await screen.findByTestId('workout.camera')).toBeTruthy()
        await fireEvent.press(toggle())
        await waitFor(() =>
            expect(toggle().props.accessibilityLabel).toBe('음성 꺼짐')
        )
        // The 설정 preference is untouched.
        expect((await t.repos.profile.get())?.voiceEnabled).toBe(true)
    })
})

describe('trial #5 P11 — the summary records only what was answered', () => {
    it('a chosen RPE and pain are stored; an RPE tapped again is skipped', async () => {
        const t = createTestContainer()
        await seed(t.repos, [
            { key: 'plank', sets: 1, seconds: 20, restSec: 15 },
        ])
        await t.app.workout.start({ cameraAvailable: false })
        t.clock.advance(3_000 + 20_000 + 1_000)
        const sessionId = (await t.app.workout.tick()).unwrap().sessionId
        await renderRouter(routes, {
            initialUrl: `/summary?sessionId=${sessionId}`,
            wrapper: providersFor(t),
        })
        const rpe = await screen.findByTestId('summary.rpe')
        const pain = screen.getByTestId('summary.pain')
        // Nothing preselected.
        for (const scale of [rpe, pain])
            expect(
                within(scale)
                    .getAllByRole('radio')
                    .some((r) => r.props.accessibilityState?.checked)
            ).toBe(false)
        expect(screen.getByText('통증 없이 기록하기')).toBeTruthy()

        await fireEvent.press(within(rpe).getByLabelText('7'))
        await fireEvent.press(within(rpe).getByLabelText('7')) // changed my mind
        await fireEvent.press(within(pain).getByLabelText('2'))
        expect(screen.getByText('기록하기')).toBeTruthy()
        await fireEvent.press(screen.getByTestId('summary.save'))
        await screen.findByTestId('pain.followUp')
        const session = await t.repos.sessions.get(sessionId)
        expect(session?.painAfter).toBe(2)
        expect(session?.rpe).toBeUndefined()
    })

    it('stores an RPE the user chose', async () => {
        const t = createTestContainer()
        await seed(t.repos, [
            { key: 'plank', sets: 1, seconds: 20, restSec: 15 },
        ])
        await t.app.workout.start({ cameraAvailable: false })
        t.clock.advance(3_000 + 20_000 + 1_000)
        const sessionId = (await t.app.workout.tick()).unwrap().sessionId
        await renderRouter(routes, {
            initialUrl: `/summary?sessionId=${sessionId}`,
            wrapper: providersFor(t),
        })
        await fireEvent.press(
            within(await screen.findByTestId('summary.rpe')).getByLabelText('8')
        )
        await fireEvent.press(
            within(screen.getByTestId('summary.pain')).getByLabelText(
                '0, 통증 없음'
            )
        )
        await fireEvent.press(screen.getByTestId('summary.save'))
        await screen.findByTestId('pain.followUp')
        const session = await t.repos.sessions.get(sessionId)
        expect(session).toMatchObject({ rpe: 8, painAfter: 0, light: 'green' })
    })
})

describe('trial #5 P12 — a finished workout whose summary was never answered', () => {
    it('is offered on 오늘 and goes away once answered', async () => {
        const t = createTestContainer()
        await seed(t.repos, [
            { key: 'plank', sets: 2, seconds: 20, restSec: 15 },
        ])
        // The workout ran out while the app was closed (timed sets replayed).
        await t.app.workout.start({ cameraAvailable: false })
        t.clock.advance(5 * 60_000)
        await t.app.workout.tick()
        await open(t)

        const card = await screen.findByTestId('today.summary')
        expect(within(card).getByText('운동 요약이 남았어요')).toBeTruthy()
        expect(
            within(card).getByText('2세트 완료 · 목표 달성 2세트')
        ).toBeTruthy()
        await fireEvent.press(card)
        expect(await screen.findByTestId('summary.screen')).toBeTruthy()
        await fireEvent.press(screen.getByTestId('summary.save'))
        await fireEvent.press(await screen.findByTestId('pain.done'))
        expect(await screen.findByTestId('today.screen')).toBeTruthy()
        await waitFor(() =>
            expect(screen.queryByTestId('today.summary')).toBeNull()
        )
    })
})
