import { screen } from '@testing-library/react-native'
import { renderUi } from '../../__tests__/render'
import { PhaseLabel, SetProgress, StatusBanner, TrafficLight } from '../status'

describe('StatusBanner', () => {
    it('announces warnings as alerts', async () => {
        await renderUi(
            <StatusBanner message="몸이 화면 밖" tone="warning" icon="person" />
        )
        expect(
            screen.getByRole('alert', { name: '몸이 화면 밖' })
        ).toBeOnTheScreen()
    })

    it('reads informational states as text', async () => {
        await renderUi(
            <StatusBanner message="인식 중" size="regular" testID="b" />,
            { reduceMotion: true }
        )
        expect(screen.getByTestId('b')).toHaveAccessibleName('인식 중')
        expect(screen.queryByRole('alert')).toBeNull()
    })

    it('constrains a long message to the status banner container', async () => {
        const message = '상태 안내 '.repeat(20)
        await renderUi(<StatusBanner message={message} testID="banner" />)
        expect(screen.getByTestId('banner')).toHaveStyle({ maxWidth: '100%' })
        expect(screen.getByText(message)).toHaveStyle({
            flexShrink: 1,
            minWidth: 0,
        })
    })

    it.each(['neutral', 'success', 'danger'] as const)(
        'renders tone %s',
        async (tone) => {
            await renderUi(<StatusBanner message="상태" tone={tone} />)
            expect(screen.getByText('상태')).toBeOnTheScreen()
        }
    )
})

describe('PhaseLabel', () => {
    it('uses default Korean phase words', async () => {
        await renderUi(<PhaseLabel phase="rest" />)
        expect(screen.getByText('휴식')).toBeOnTheScreen()
    })

    it('accepts overrides', async () => {
        await renderUi(
            <>
                <PhaseLabel phase="work" label="GO" size="large" testID="p" />
                <PhaseLabel
                    phase="finished"
                    labels={{
                        prepare: 'p',
                        work: 'w',
                        rest: 'r',
                        paused: 'z',
                        finished: 'done',
                    }}
                />
            </>
        )
        expect(screen.getByTestId('p')).toHaveAccessibleName('GO')
        expect(screen.getByText('done')).toBeOnTheScreen()
    })
})

describe('SetProgress', () => {
    it('shows 세트 2/3 with done, current and upcoming dots', async () => {
        await renderUi(<SetProgress current={2} total={3} testID="sp" />)
        const progress = screen.getByRole('progressbar', { name: '세트 2/3' })
        expect(progress).toHaveAccessibilityValue({ min: 0, max: 3, now: 2 })
        expect(screen.getByTestId('sp-dot-1')).toHaveStyle({
            backgroundColor: '#92E82A',
        })
        expect(screen.getByTestId('sp-dot-2')).toHaveStyle({
            borderColor: '#92E82A',
        })
        expect(screen.getByTestId('sp-dot-3')).toHaveStyle({
            backgroundColor: 'rgba(235, 235, 245, 0.18)',
        })
    })

    it('clamps and formats', async () => {
        await renderUi(
            <SetProgress
                current={9}
                total={2.7}
                format={(c, t) => `Set ${c} of ${t}`}
                showDots={false}
                color="#0A84FF"
            />
        )
        expect(screen.getByText('Set 2 of 2')).toBeOnTheScreen()
    })
})

describe('TrafficLight', () => {
    it('lights one lamp and names its meaning', async () => {
        await renderUi(
            <TrafficLight
                light="red"
                label="중단"
                description="전문가와 상담해 보세요"
                testID="tl"
            />
        )
        expect(screen.getByTestId('tl')).toHaveAccessibleName(
            '빨강: 중단. 전문가와 상담해 보세요'
        )
        expect(screen.getByTestId('tl-red-lit')).toBeOnTheScreen()
        expect(screen.getByTestId('tl-green')).toBeOnTheScreen()
    })

    it('works without a description and with custom names', async () => {
        await renderUi(
            <TrafficLight
                light="green"
                label="계속"
                names={{ green: 'G', yellow: 'Y', red: 'R' }}
                size={10}
            />
        )
        expect(screen.getByLabelText('G: 계속')).toBeOnTheScreen()
    })
})
