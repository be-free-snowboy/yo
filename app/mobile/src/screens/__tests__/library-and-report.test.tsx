import { ManualClock, seed, trained } from '@yo/application/testing'
import { asId } from '@yo/domain'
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
import { ExerciseDetailScreen } from '../exercises/ExerciseDetailScreen'
import { ExercisesScreen } from '../exercises/ExercisesScreen'
import { NewExerciseScreen } from '../exercises/NewExerciseScreen'
import { DayDetailScreen } from '../report/DayDetailScreen'
import { ReportScreen } from '../report/ReportScreen'
import { ActionPlansScreen } from '../settings/ActionPlansScreen'
import { MorningPainScreen } from '../workout/MorningPainScreen'

const routes = {
    _layout: () => <Slot />,
    'exercises/index': ExercisesScreen,
    'exercises/[exerciseId]': ExerciseDetailScreen,
    'exercise-new': NewExerciseScreen,
    'report/index': ReportScreen,
    'report/day/[date]': DayDetailScreen,
    'settings/action-plans': ActionPlansScreen,
    'morning-pain': MorningPainScreen,
}

async function trainedWeek() {
    const t = createTestContainer({
        clock: ManualClock.at('2026-12-18', '20:00'),
    })
    const { pieces } = await seed(
        t.repos,
        [
            { key: 'step-up', sets: 2, reps: 12, template: 'starter' },
            { key: 'plank', sets: 2, seconds: 30 },
        ],
        { days: ['mon', 'wed', 'fri'] }
    )
    await trained(t.repos, ['2026-12-14', '2026-12-16'], pieces, { rpe: 7 })
    return t
}

describe('운동 목록 · 목표 고치기 · 보관', () => {
    afterEach(() => jest.restoreAllMocks())

    it('edits multiple weekday pills in place and refreshes only the selected exercise', async () => {
        const t = createTestContainer({
            clock: ManualClock.at('2026-12-20', '18:00'),
        })
        await seed(
            t.repos,
            [
                { key: 'plank', sets: 2, seconds: 30 },
                { key: 'step-up', sets: 1, seconds: 20 },
            ],
            { date: '2026-12-21', days: ['mon', 'tue', 'wed'] }
        )
        await renderRouter(routes, {
            initialUrl: '/exercises',
            wrapper: providersFor(t),
        })
        const plankBadge = await screen.findByTestId(
            'exercise.schedule.ex.plank'
        )
        expect(within(plankBadge).getByText('월·화·수')).toBeTruthy()

        const reloadExercises = jest.spyOn(t.app.exercises, 'execute')
        const loadMoveOptions = jest.spyOn(t.app.workoutMoveOptions, 'execute')
        await fireEvent.press(plankBadge)
        const editor = within(screen.getByTestId('exercise.weekdayEditor'))
        expect(reloadExercises).not.toHaveBeenCalled()
        expect(loadMoveOptions).not.toHaveBeenCalled()
        expect(screen.getByTestId('exercises.screen')).toBeTruthy()
        expect(screen.queryByTestId('exercise.detail')).toBeNull()
        expect(editor.getAllByRole('checkbox')).toHaveLength(7)
        expect(
            editor.getByRole('button', {
                name: '운동 요일 저장',
                disabled: true,
            })
        ).toBeTruthy()
        const monday = editor.getByRole('checkbox', {
            name: '월요일',
            checked: true,
        })
        await fireEvent.press(monday)
        await fireEvent.press(
            editor.getByRole('checkbox', { name: '목요일', checked: false })
        )
        await fireEvent.press(
            editor.getByRole('checkbox', { name: '일요일', checked: false })
        )
        expect(
            editor.getByRole('checkbox', { name: '월요일', checked: false })
        ).toBeTruthy()
        await fireEvent.press(
            editor.getByRole('button', { name: '운동 요일 저장' })
        )
        await waitFor(() =>
            expect(
                within(
                    screen.getByTestId('exercise.schedule.ex.plank')
                ).getByText('화·수·목·일')
            ).toBeTruthy()
        )
        expect(
            editor.getByRole('checkbox', { name: '일요일', checked: true })
        ).toBeTruthy()
        expect(
            within(
                screen.getByTestId('exercise.schedule.ex.step-up')
            ).getByText('월·화·수')
        ).toBeTruthy()
        await fireEvent.press(editor.getByRole('button', { name: '닫기' }))
        expect(screen.queryByTestId('exercise.weekdayEditor')).toBeNull()
        expect(screen.getByTestId('exercises.screen')).toBeTruthy()
    })

    it('lists exercises with goals and template status, edits a goal as a new version and archives', async () => {
        const t = await trainedWeek()
        await renderRouter(routes, {
            initialUrl: '/exercises',
            wrapper: providersFor(t),
        })
        expect(await screen.findByText('스텝업')).toBeTruthy()
        expect(screen.getByText('2세트 × 12회')).toBeTruthy()
        expect(screen.getByText('시험 5회 필요')).toBeTruthy()
        expect(screen.getByText('타이머로 해요')).toBeTruthy()

        await fireEvent.press(screen.getByTestId('exercise.ex.plank'))
        expect(await screen.findByTestId('exercise.detail')).toBeTruthy()
        const [, moreSeconds] = screen.getAllByLabelText('증가')
        if (!moreSeconds) throw new Error('no seconds stepper')
        await fireEvent.press(moreSeconds)
        await fireEvent.press(screen.getByTestId('exercise.goal.save'))
        expect(
            await screen.findByText('새 목표가 오늘부터 적용돼요')
        ).toBeTruthy()
        expect(
            within(screen.getByTestId('exercise.detail')).queryByText(
                '새 목표가 오늘부터 적용돼요'
            )
        ).toBeNull()
        const history = await t.repos.setPieces.historyFor(asId('ex.plank'))
        expect(history.all()).toHaveLength(2)
        expect(history.latest()).toMatchObject({
            source: 'user',
            target: { type: 'time', seconds: 35 },
        })

        jest.spyOn(Alert, 'alert').mockImplementation(
            (_t, _m, buttons?: AlertButton[]) => {
                buttons?.find((b) => b.style === 'destructive')?.onPress?.()
            }
        )
        await fireEvent.press(screen.getByText('운동 보관'))
        await waitFor(async () =>
            expect((await t.repos.exercises.list()).map((e) => e.id)).toEqual([
                'ex.step-up',
            ])
        )
    })

    it('registers a new timer exercise from 운동 등록', async () => {
        const t = await trainedWeek()
        await renderRouter(routes, {
            initialUrl: '/exercise-new',
            wrapper: providersFor(t),
        })
        await fireEvent.changeText(
            await screen.findByTestId('newExercise.name'),
            '계단 오르기'
        )
        await fireEvent.press(screen.getByText('허벅지 앞'))
        await fireEvent.press(screen.getByTestId('newExercise.goal.save'))
        expect(await screen.findByTestId('exercise.detail')).toBeTruthy()
        expect(
            (await t.repos.exercises.list()).some(
                (e) => e.name === '계단 오르기'
            )
        ).toBe(true)
    })
})

describe('리포트', () => {
    it('shows the week rings and the month calendar', async () => {
        const t = await trainedWeek()
        await renderRouter(routes, {
            initialUrl: '/report',
            wrapper: providersFor(t),
        })
        expect(await screen.findByTestId('report.screen')).toBeTruthy()
        expect(screen.getByText('이번 주')).toBeTruthy()
        expect(screen.getByText('캘린더')).toBeTruthy()
        expect(screen.getByTestId('report.calendar')).toBeTruthy()
    })

    it('opens a calendar day with its sets and RPE', async () => {
        const t = await trainedWeek()
        await renderRouter(routes, {
            initialUrl: '/report/day/2026-12-14',
            wrapper: providersFor(t),
        })
        expect(await screen.findByTestId('day.screen')).toBeTruthy()
        expect(screen.getByText('12월 14일 월요일')).toBeTruthy()
        expect(screen.getByText('RPE 7')).toBeTruthy()
        expect(screen.getByText('스텝업 · 1세트')).toBeTruthy()
    })
})

describe('실행 계획과 다음날 통증', () => {
    it('adds a weekday + time + place reminder and schedules it', async () => {
        const t = await trainedWeek()
        await renderRouter(routes, {
            initialUrl: '/settings/action-plans',
            wrapper: providersFor(t),
        })
        expect(await screen.findByText('아직 실행 계획이 없어요')).toBeTruthy()
        await fireEvent.press(screen.getByLabelText('토, 토요일'))
        await fireEvent.changeText(
            screen.getByTestId('actionPlans.place'),
            '거실'
        )
        await fireEvent.press(screen.getByTestId('actionPlans.add'))
        expect(await screen.findByText('토요일 19:30')).toBeTruthy()
        expect(
            [...t.notifications.pending.values()].some((n) =>
                n.body.includes('거실')
            )
        ).toBe(true)
    })

    it('turns the light red when pain rose the next morning and asks which exercise hurt', async () => {
        const t = await trainedWeek()
        const [, wednesday] = await t.repos.sessions.between(
            t.clock.today().addDays(-7),
            t.clock.today()
        )
        if (!wednesday) throw new Error('no session')
        await renderRouter(routes, {
            initialUrl: `/morning-pain?sessionId=${wednesday.id}`,
            wrapper: providersFor(t),
        })
        expect(await screen.findByTestId('morningPain.screen')).toBeTruthy()
        for (let i = 0; i < 7; i++)
            await fireEvent.press(screen.getByLabelText('증가'))
        await fireEvent.press(screen.getByTestId('morningPain.save'))
        expect(await screen.findByText('빨강 · 중단')).toBeTruthy()
        expect(screen.getByText(/전문가 상담을 권해요/)).toBeTruthy()
        expect(screen.getByText('어느 운동이 아팠나요?')).toBeTruthy()

        await fireEvent.press(screen.getByLabelText('스텝업'))
        await fireEvent.press(screen.getByTestId('pain.confirm'))
        await waitFor(async () =>
            expect(
                (await t.repos.sessions.get(wednesday.id))?.painfulExercises
            ).toEqual(['ex.step-up'])
        )
    })

    it('says so instead of crashing on a malformed link', async () => {
        const t = await trainedWeek()
        await renderRouter(routes, {
            initialUrl: '/morning-pain?sessionId=%20bad',
            wrapper: providersFor(t),
        })
        expect(await screen.findByText('app.session_not_found')).toBeTruthy()
    })
})
