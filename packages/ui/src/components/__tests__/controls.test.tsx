import { fireEvent, screen } from '@testing-library/react-native'
import { useState } from 'react'
import { darkTheme } from '../../theme'
import { renderUi } from '../../__tests__/render'
import {
    Button,
    buttonColors,
    IconButton,
    SegmentedControl,
    Stepper,
    stepValue,
    Toggle,
} from '../controls'

describe('buttonColors', () => {
    const c = darkTheme.colors
    it('maps every variant', () => {
        expect(buttonColors('filled', '#A0FF0A', c)).toEqual({
            background: '#A0FF0A',
            foreground: '#000000',
        })
        expect(buttonColors('tinted', '#0A84FF', c)).toEqual({
            background: 'rgba(10, 132, 255, 0.2)',
            foreground: '#0A84FF',
        })
        expect(buttonColors('gray', '#0A84FF', c).background).toBe(c.elevated)
        expect(buttonColors('plain', '#0A84FF', c).background).toBe(
            'transparent'
        )
        expect(buttonColors('tinted', 'red', c).background).toBe('red')
    })
})

describe('Button', () => {
    it('commits with a light impact', async () => {
        const onPress = jest.fn()
        const { haptics } = await renderUi(
            <Button title="운동 시작" onPress={onPress} />
        )
        const button = screen.getByRole('button', { name: '운동 시작' })
        await fireEvent(button, 'pressIn')
        await fireEvent(button, 'pressOut')
        await fireEvent.press(button)
        expect(onPress).toHaveBeenCalledTimes(1)
        expect(haptics.events).toEqual([{ kind: 'impact', style: 'light' }])
    })

    it('ignores presses while disabled', async () => {
        const onPress = jest.fn()
        await renderUi(<Button title="저장" disabled onPress={onPress} />)
        const button = screen.getByRole('button', { name: '저장' })
        expect(button).toBeDisabled()
        await fireEvent.press(button)
        expect(onPress).not.toHaveBeenCalled()
    })

    it('shows busy state while loading', async () => {
        const onPress = jest.fn()
        await renderUi(
            <Button
                title="저장"
                loading
                icon="check"
                size="large"
                onPress={onPress}
            />
        )
        const button = screen.getByRole('button', { name: '저장' })
        expect(button).toBeBusy()
        await fireEvent.press(button)
        expect(onPress).not.toHaveBeenCalled()
    })

    it('supports variants, sizes and custom haptics', async () => {
        const { haptics } = await renderUi(
            <>
                <Button
                    title="a"
                    variant="tinted"
                    size="small"
                    haptic="none"
                    onPress={jest.fn()}
                />
                <Button
                    title="b"
                    variant="gray"
                    fullWidth
                    tint="#FA114F"
                    haptic="selection"
                    onPress={jest.fn()}
                />
                <Button
                    title="c"
                    variant="plain"
                    onPress={jest.fn()}
                    accessibilityHint="hint"
                    testID="c"
                />
            </>
        )
        await fireEvent.press(screen.getByRole('button', { name: 'a' }))
        await fireEvent.press(screen.getByRole('button', { name: 'b' }))
        expect(haptics.events).toEqual([{ kind: 'selection' }])
        expect(screen.getByTestId('c')).toBeOnTheScreen()
    })

    it('dims instead of scaling with Reduce Motion', async () => {
        const onPress = jest.fn()
        await renderUi(<Button title="x" onPress={onPress} />, {
            reduceMotion: true,
        })
        const button = screen.getByRole('button', { name: 'x' })
        await fireEvent(button, 'pressIn')
        await fireEvent(button, 'pressOut')
        await fireEvent.press(button)
        expect(onPress).toHaveBeenCalled()
    })
})

describe('IconButton', () => {
    it('is labelled, pressable and long-pressable', async () => {
        const onPress = jest.fn()
        const onLongPress = jest.fn()
        const { haptics } = await renderUi(
            <IconButton
                icon="pause"
                accessibilityLabel="일시정지"
                onPress={onPress}
                onLongPress={onLongPress}
                size="large"
                variant="filled"
            />
        )
        const button = screen.getByRole('button', { name: '일시정지' })
        await fireEvent.press(button)
        await fireEvent(button, 'longPress')
        expect(onPress).toHaveBeenCalledTimes(1)
        expect(onLongPress).toHaveBeenCalledTimes(1)
        expect(haptics.events).toHaveLength(1)
    })

    it('accepts numeric and small sizes and disables', async () => {
        const onPress = jest.fn()
        await renderUi(
            <>
                <IconButton
                    icon="plus"
                    accessibilityLabel="더하기"
                    size={50}
                    onPress={onPress}
                    disabled
                />
                <IconButton
                    icon="minus"
                    accessibilityLabel="빼기"
                    size="small"
                    tint="#FFFFFF"
                    onPress={onPress}
                />
            </>
        )
        await fireEvent.press(screen.getByRole('button', { name: '더하기' }))
        expect(onPress).not.toHaveBeenCalled()
        expect(screen.getByRole('button', { name: '빼기' })).toBeEnabled()
    })
})

function SegmentedHarness({
    onChange,
}: {
    readonly onChange: (v: string) => void
}) {
    const [value, setValue] = useState<string | null>(null)
    return (
        <SegmentedControl
            accessibilityLabel="기간"
            segments={[
                { value: 'week', label: '주' },
                { value: 'month', label: '월', accessibilityLabel: '한 달' },
            ]}
            value={value}
            onChange={(v) => {
                setValue(v)
                onChange(v)
            }}
            testID="seg"
        />
    )
}

describe('SegmentedControl', () => {
    it('selects segments with selection haptics', async () => {
        const onChange = jest.fn()
        const { haptics } = await renderUi(
            <SegmentedHarness onChange={onChange} />
        )
        await fireEvent(screen.getByTestId('seg'), 'layout', {
            nativeEvent: { layout: { width: 200, height: 36, x: 0, y: 0 } },
        })
        const week = screen.getByRole('tab', { name: '주' })
        expect(week).not.toBeSelected()
        await fireEvent.press(week)
        expect(onChange).toHaveBeenCalledWith('week')
        expect(screen.getByRole('tab', { name: '주' })).toBeSelected()
        await fireEvent.press(screen.getByRole('tab', { name: '주' }))
        expect(onChange).toHaveBeenCalledTimes(1)
        await fireEvent.press(screen.getByRole('tab', { name: '한 달' }))
        expect(onChange).toHaveBeenLastCalledWith('month')
        expect(haptics.events).toEqual([
            { kind: 'selection' },
            { kind: 'selection' },
        ])
    })

    it('can be disabled', async () => {
        const onChange = jest.fn()
        await renderUi(
            <SegmentedControl
                segments={[{ value: 1, label: 'one' }]}
                value={null}
                onChange={onChange}
                disabled
            />
        )
        await fireEvent.press(screen.getByRole('tab', { name: 'one' }))
        expect(onChange).not.toHaveBeenCalled()
    })
})

function StepperHarness({
    initial,
    max,
}: {
    readonly initial: number
    readonly max?: number
}) {
    const [value, setValue] = useState(initial)
    return (
        <Stepper
            accessibilityLabel="통증"
            value={value}
            min={0}
            {...(max === undefined ? {} : { max })}
            format={(v) => `${v}점`}
            onChange={setValue}
            testID="stepper"
        />
    )
}

describe('Stepper', () => {
    it('clamps values', () => {
        expect(stepValue(5, 1, 0, 10)).toBe(6)
        expect(stepValue(10, 1, 0, 10)).toBe(10)
        expect(stepValue(0, -1, 0, 10)).toBe(0)
        expect(stepValue(0.1, 0.2, 0, 1)).toBe(0.3)
    })

    it('steps within bounds with buttons', async () => {
        const { haptics } = await renderUi(
            <StepperHarness initial={9} max={10} />
        )
        const stepper = screen.getByRole('adjustable', { name: '통증' })
        expect(stepper).toHaveAccessibilityValue({
            now: 9,
            min: 0,
            max: 10,
            text: '9점',
        })
        await fireEvent.press(screen.getByLabelText('증가'))
        expect(screen.getByText('10점')).toBeOnTheScreen()
        expect(screen.getByLabelText('증가')).toBeDisabled()
        await fireEvent.press(screen.getByLabelText('증가'))
        expect(screen.getByText('10점')).toBeOnTheScreen()
        await fireEvent.press(screen.getByLabelText('감소'))
        expect(screen.getByText('9점')).toBeOnTheScreen()
        expect(haptics.events).toEqual([
            { kind: 'selection' },
            { kind: 'selection' },
        ])
    })

    it('responds to VoiceOver adjustable actions', async () => {
        await renderUi(<StepperHarness initial={0} />)
        const stepper = screen.getByRole('adjustable', { name: '통증' })
        expect(stepper).toHaveAccessibilityValue({ now: 0, min: 0 })
        await fireEvent(stepper, 'accessibilityAction', {
            nativeEvent: { actionName: 'decrement' },
        })
        expect(screen.getByText('0점')).toBeOnTheScreen()
        await fireEvent(stepper, 'accessibilityAction', {
            nativeEvent: { actionName: 'increment' },
        })
        expect(screen.getByText('1점')).toBeOnTheScreen()
    })

    it('renders the large variant', async () => {
        await renderUi(
            <Stepper
                accessibilityLabel="x"
                value={3}
                onChange={jest.fn()}
                size="large"
                valueColor="#FF0000"
                disabled
            />
        )
        expect(screen.getByLabelText('감소')).toBeDisabled()
        expect(screen.getByText('3')).toBeOnTheScreen()
    })
})

describe('Toggle', () => {
    it('reports changes', async () => {
        const onValueChange = jest.fn()
        await renderUi(
            <Toggle
                value={false}
                onValueChange={onValueChange}
                accessibilityLabel="음성 안내"
                testID="t"
                tint="#FF0000"
            />
        )
        await fireEvent(screen.getByTestId('t'), 'valueChange', true)
        expect(onValueChange).toHaveBeenCalledWith(true)
    })
})
