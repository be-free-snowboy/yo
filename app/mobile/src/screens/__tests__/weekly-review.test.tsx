import { ManualClock, seed, trained } from '@yo/application/testing'
import { asId } from '@yo/domain'
import { Stack } from 'expo-router'
import {
    fireEvent,
    renderRouter,
    screen,
    waitFor,
} from 'expo-router/testing-library'
import { createTestContainer, providersFor } from '../../testing/test-container'
import { ReviewScreen } from '../review/ReviewScreen'
import { TodayScreen } from '../today/TodayScreen'

const routes = {
    _layout: () => <Stack screenOptions={{ headerShown: false }} />,
    'today/index': TodayScreen,
    review: ReviewScreen,
}

/** A week of step-ups done with reps to spare, reviewed on its last day (Sunday). */
async function reviewedWeek() {
    const t = createTestContainer({
        clock: ManualClock.at('2026-12-20', '19:00'),
    })
    const { pieces } = await seed(
        t.repos,
        [{ key: 'step-up', sets: 3, reps: 12, restSec: 60 }],
        {
            date: '2026-12-18',
            days: ['mon', 'wed', 'fri'],
        }
    )
    await trained(t.repos, ['2026-12-14', '2026-12-16', '2026-12-18'], pieces, {
        achieved: (piece) => piece.amount + 2,
        rpe: 7,
    })
    return t
}

describe('주간 리뷰: 무엇이 왜 바뀌었는지 → 수락 → 백업', () => {
    it('shows the diff with its reason, accepts it and offers a backup file', async () => {
        const t = await reviewedWeek()
        await renderRouter(routes, {
            initialUrl: '/today',
            wrapper: providersFor(t),
        })

        await fireEvent.press(await screen.findByTestId('today.review'))
        expect(await screen.findByTestId('review.screen')).toBeTruthy()
        expect(screen.getByText('무엇이 왜 바뀌었는지')).toBeTruthy()
        expect(screen.getByText('계획한 3일 중 3일 운동')).toBeTruthy()
        // The rule engine raised the goal and says why, in one line.
        const diff = screen.getByTestId('review.diff.ex.step-up')
        expect(diff).toBeTruthy()
        expect(screen.getByText(/3세트 × 12회 → 3세트 × 1[34]회/)).toBeTruthy()
        expect(screen.getByText('변경')).toBeTruthy()

        // Nothing is stored before the decision (invariant 4: versions only on accept).
        const stepUp = asId<'Exercise'>('ex.step-up')
        const before = (await t.repos.setPieces.historyFor(stepUp)).all().length

        await fireEvent.press(screen.getByTestId('review.accept'))
        expect(
            await screen.findByText('다음 주 플랜을 시작했어요')
        ).toBeTruthy()
        const after = (await t.repos.setPieces.historyFor(stepUp)).all().length
        expect(after).toBe(before + 1)
        const next = await t.repos.plans.activeOn(t.clock.today().addDays(1))
        expect(next?.status).toBe('active')

        await fireEvent.press(screen.getByTestId('review.backup'))
        await waitFor(() => expect(t.backupFiles.shared).toHaveLength(1))
        expect(t.backupFiles.shared[0]?.fileName).toBe(
            'yo-backup-2026-12-20.json'
        )
    })

    it('stores the user’s own goal for next week and keeps it in the proposal', async () => {
        const t = await reviewedWeek()
        await renderRouter(routes, {
            initialUrl: '/review',
            wrapper: providersFor(t),
        })
        expect(await screen.findByTestId('review.screen')).toBeTruthy()

        await fireEvent.press(screen.getByText('고치기'))
        // The first stepper is the sets stepper: 3 → 4.
        const [moreSets] = screen.getAllByLabelText('증가')
        if (!moreSets) throw new Error('no stepper')
        await fireEvent.press(moreSets)
        await fireEvent.press(screen.getByTestId('review.edit.ex.step-up.save'))

        await waitFor(() => expect(screen.getByText(/→ 4세트 ×/)).toBeTruthy())
        const history = await t.repos.setPieces.historyFor(
            asId<'Exercise'>('ex.step-up')
        )
        expect(history.latest()?.source).toBe('user')
        expect(history.latest()?.sets).toBe(4)
    })

    it('keeps the schedule the user took when a goal is edited afterwards (trial #5, P13)', async () => {
        const t = createTestContainer({
            clock: ManualClock.at('2026-12-20', '19:00'),
        })
        const { pieces } = await seed(
            t.repos,
            [{ key: 'step-up', sets: 3, reps: 12, restSec: 60 }],
            { date: '2026-12-14', days: ['mon', 'wed', 'fri'] }
        )
        // One of three planned days: the review suggests fewer days.
        await trained(t.repos, ['2026-12-16'], pieces, { rpe: 7 })
        await renderRouter(routes, {
            initialUrl: '/review',
            wrapper: providersFor(t),
        })
        const card = await screen.findByTestId('review.schedule')
        expect(card).toBeTruthy()
        await fireEvent.press(screen.getByText(/이렇게 바꾸기/))
        await waitFor(() =>
            expect(screen.queryByTestId('review.schedule')).toBeNull()
        )
        const taken = await t.app.prepareReview.execute()
        const suggested = taken.ok
            ? taken.value.review.scheduleSuggestion?.days
            : undefined
        expect(suggested?.length).toBeGreaterThan(0)

        await fireEvent.press(screen.getByText('고치기'))
        const [moreSets] = screen.getAllByLabelText('증가')
        if (!moreSets) throw new Error('no stepper')
        await fireEvent.press(moreSets)
        await fireEvent.press(screen.getByTestId('review.edit.ex.step-up.save'))
        await waitFor(() => expect(screen.getByText(/→ 4세트 ×/)).toBeTruthy())
        // The schedule card stays gone: the proposal still uses the chosen days.
        expect(screen.queryByTestId('review.schedule')).toBeNull()

        await fireEvent.press(screen.getByTestId('review.accept'))
        await screen.findByText('다음 주 플랜을 시작했어요')
        const next = await t.repos.plans.activeOn(t.clock.today().addDays(1))
        expect(next?.plannedDays()).toEqual(suggested)
    })
})
