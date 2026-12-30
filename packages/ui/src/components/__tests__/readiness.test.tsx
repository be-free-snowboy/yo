import { fireEvent, screen } from '@testing-library/react-native'
import { useState } from 'react'
import { renderUi } from '../../__tests__/render'
import { ReadinessPicker, type ReadinessDraft } from '../wellbeing'

function Harness({
    onChange,
}: {
    readonly onChange: (d: ReadinessDraft) => void
}) {
    const [value, setValue] = useState<ReadinessDraft>({
        sleep: null,
        fatigue: null,
        pain: 0,
    })
    return (
        <ReadinessPicker
            value={value}
            painColor="#30D158"
            onChange={(next) => {
                setValue(next)
                onChange(next)
            }}
            testID="readiness"
        />
    )
}

describe('ReadinessPicker', () => {
    it('collects the three taps', async () => {
        const onChange = jest.fn()
        await renderUi(<Harness onChange={onChange} />)
        await fireEvent.press(screen.getByRole('tab', { name: '잘 잤어요' }))
        await fireEvent.press(screen.getByRole('tab', { name: '피곤해요' }))
        await fireEvent.press(screen.getByLabelText('증가'))
        await fireEvent.press(screen.getByLabelText('증가'))
        expect(onChange).toHaveBeenLastCalledWith({
            sleep: 1,
            fatigue: 3,
            pain: 2,
        })
        expect(
            screen.getByRole('adjustable', { name: '통증' })
        ).toHaveAccessibilityValue({ now: 2, min: 0, max: 10 })
        expect(screen.getByRole('tab', { name: '잘 잤어요' })).toBeSelected()
    })
})
