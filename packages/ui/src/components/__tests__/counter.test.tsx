import { fireEvent, screen } from '@testing-library/react-native'
import { renderUi } from '../../__tests__/render'
import { BigCounter, RepAdjuster } from '../counter'

describe('BigCounter', () => {
    it('shows the count and target and is announced politely', async () => {
        const { rerender } = await renderUi(
            <BigCounter value={7} target={12} testID="c" />
        )
        const counter = screen.getByTestId('c')
        expect(counter).toHaveAccessibleName('반복 7 / 12')
        expect(counter).toHaveAccessibilityValue({ now: 7, min: 0, max: 12 })
        expect(screen.getByText('7')).toBeOnTheScreen()
        expect(screen.getByText('/ 12')).toBeOnTheScreen()
        await rerender(<BigCounter value={8} target={12} testID="c" />)
        expect(screen.getByText('8')).toBeOnTheScreen()
    })

    it('works without a target and with Reduce Motion', async () => {
        const { rerender } = await renderUi(
            <BigCounter
                value={3}
                label="횟수"
                size={120}
                color="#FFFFFF"
                testID="c"
            />,
            {
                reduceMotion: true,
            }
        )
        expect(screen.getByTestId('c')).toHaveAccessibleName('횟수 3')
        await rerender(
            <BigCounter value={4} label="횟수" size={120} testID="c" />
        )
        expect(screen.getByText('4')).toBeOnTheScreen()
    })
})

describe('RepAdjuster', () => {
    it('reports ±1 corrections with medium haptics', async () => {
        const onAdjust = jest.fn()
        const { haptics } = await renderUi(
            <RepAdjuster onAdjust={onAdjust} testID="adj" />
        )
        await fireEvent.press(
            screen.getByRole('button', { name: '한 개 더하기' })
        )
        await fireEvent.press(
            screen.getByRole('button', { name: '한 개 빼기' })
        )
        expect(onAdjust.mock.calls).toEqual([[1], [-1]])
        expect(haptics.events).toEqual([
            { kind: 'impact', style: 'medium' },
            { kind: 'impact', style: 'medium' },
        ])
    })

    it('can block a direction', async () => {
        const onAdjust = jest.fn()
        await renderUi(
            <RepAdjuster
                onAdjust={onAdjust}
                canDecrement={false}
                canIncrement={false}
            />
        )
        expect(
            screen.getByRole('button', { name: '한 개 빼기' })
        ).toBeDisabled()
        expect(
            screen.getByRole('button', { name: '한 개 더하기' })
        ).toBeDisabled()
    })
})
