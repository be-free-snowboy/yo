import { fireEvent, screen } from '@testing-library/react-native'
import { renderUi } from '../../__tests__/render'
import {
    CalendarMonth,
    DEFAULT_CALENDAR_LABELS,
    describeDay,
    WeekStrip,
} from '../calendar'

const days = {
    '2026-12-03': { rings: { volume: 1, achievement: 0.5, consistency: 1 } },
    '2026-12-05': {
        rings: { volume: 1.2, achievement: 1, consistency: 1 },
        extra: true,
    },
}

describe('describeDay', () => {
    it('reads date, today, rings and the extra-workout star', () => {
        expect(
            describeDay(
                '2026-12-05',
                days['2026-12-05'],
                true,
                DEFAULT_CALENDAR_LABELS
            )
        ).toBe(
            '12월 5일, 오늘, 볼륨 120%, 달성 100%, 꾸준함 100%, 계획 외 운동'
        )
        expect(
            describeDay('2026-12-06', undefined, false, DEFAULT_CALENDAR_LABELS)
        ).toBe('12월 6일')
    })
})

describe('CalendarMonth', () => {
    it('renders only the month’s days and selects one', async () => {
        const onSelect = jest.fn()
        const { haptics } = await renderUi(
            <CalendarMonth
                month="2026-12"
                weekStartsOn="mon"
                days={days}
                today="2026-12-05"
                selectedDate="2026-12-03"
                onSelectDate={onSelect}
                testID="cal"
            />
        )
        expect(screen.getAllByRole('button')).toHaveLength(31)
        expect(screen.getByRole('button', { name: /^12월 3일/ })).toBeSelected()
        await fireEvent.press(
            screen.getByRole('button', { name: /^12월 5일, 오늘/ })
        )
        expect(onSelect).toHaveBeenCalledWith('2026-12-05')
        expect(haptics.events).toEqual([{ kind: 'selection' }])
        expect(screen.getByTestId('week-2026-11-30')).toBeOnTheScreen()
    })

    it('shows week summaries in an extra column', async () => {
        await renderUi(
            <CalendarMonth
                month="2026-12"
                weekStartsOn="sun"
                days={days}
                weekSummaries={{
                    '2026-11-29': {
                        rings: { volume: 1, achievement: 1, consistency: 1 },
                        changedGoals: 2,
                    },
                    '2026-12-06': {},
                }}
            />
        )
        expect(
            screen.getByText('주간', { includeHiddenElements: true })
        ).toBeTruthy()
        expect(
            screen.getByLabelText(
                '주간, 볼륨 100%, 달성 100%, 꾸준함 100%, 목표 변경 2개'
            )
        ).toBeOnTheScreen()
        expect(screen.getByLabelText('주간')).toBeOnTheScreen()
        expect(screen.getByText('Δ2')).toBeOnTheScreen()
        // Read-only without onSelectDate.
        expect(screen.queryAllByRole('button')).toHaveLength(0)
        expect(screen.getByLabelText(/^12월 3일/)).toBeOnTheScreen()
    })
})

describe('WeekStrip', () => {
    it('renders seven days with weekday letters', async () => {
        const onSelect = jest.fn()
        await renderUi(
            <WeekStrip
                weekOf="2026-12-03"
                weekStartsOn="mon"
                days={days}
                today="2026-12-03"
                onSelectDate={onSelect}
                selectedDate="2026-12-05"
                ringSize={24}
                testID="ws"
            />
        )
        expect(screen.getAllByRole('button')).toHaveLength(7)
        expect(screen.getByText('월')).toBeOnTheScreen()
        expect(screen.getByText('일')).toBeOnTheScreen()
        await fireEvent.press(screen.getByTestId('day-2026-11-30'))
        expect(onSelect).toHaveBeenCalledWith('2026-11-30')
    })
})
