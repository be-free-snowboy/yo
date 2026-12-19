import { fireEvent, screen } from '@testing-library/react-native'
import { renderUi } from '../../__tests__/render'
import { PillBadge, ProgressBar, StatTile, TrendChart } from '../data'

describe('PillBadge', () => {
    it('renders tinted and filled variants', async () => {
        await renderUi(
            <>
                <PillBadge label="AI 제안" tone="info" />
                <PillBadge
                    label="★"
                    icon="star"
                    color="#FFD60A"
                    variant="filled"
                    accessibilityLabel="계획 외 운동"
                    testID="p"
                />
            </>
        )
        expect(screen.getByLabelText('AI 제안')).toBeOnTheScreen()
        expect(screen.getByTestId('p')).toHaveAccessibleName('계획 외 운동')
    })
})

describe('ProgressBar', () => {
    it('clamps progress for VoiceOver', async () => {
        const { rerender } = await renderUi(
            <ProgressBar progress={1.7} accessibilityLabel="주간" />
        )
        expect(
            screen.getByRole('progressbar', { name: '주간' })
        ).toHaveAccessibilityValue({ now: 100 })
        await rerender(
            <ProgressBar
                progress={0.25}
                accessibilityLabel="주간"
                color="rgba(1,2,3,1)"
                height={4}
            />
        )
        expect(screen.getByRole('progressbar')).toHaveAccessibilityValue({
            now: 25,
        })
    })
})

describe('StatTile', () => {
    it('reads label, value, unit and delta', async () => {
        await renderUi(
            <StatTile
                label="볼륨"
                value={42}
                unit="세트"
                delta={3}
                footnote="지난주 대비"
                testID="s"
            />
        )
        expect(screen.getByTestId('s')).toHaveAccessibleName(
            '볼륨, 42세트, +3, 지난주 대비'
        )
    })

    it('colours deltas by polarity', async () => {
        await renderUi(
            <>
                <StatTile
                    label="통증"
                    value={4}
                    delta={2}
                    polarity="lowerIsBetter"
                />
                <StatTile label="볼륨" value={10} delta={-2} />
                <StatTile
                    label="RPE"
                    value={7}
                    delta={1}
                    polarity="neutral"
                    deltaText="한 단계 ↑"
                />
                <StatTile label="평탄" value={1} delta={0} />
            </>
        )
        expect(screen.getByText('+2')).toHaveStyle({ color: '#FF453A' })
        expect(screen.getByText('\u22122')).toHaveStyle({ color: '#FF453A' })
        expect(screen.getByText('한 단계 ↑')).toHaveStyle({
            color: 'rgba(235, 235, 245, 0.6)',
        })
        expect(screen.getByText('0')).toBeOnTheScreen()
    })

    it('marks improvements green', async () => {
        await renderUi(
            <StatTile
                label="통증"
                value={1}
                delta={-1}
                polarity="lowerIsBetter"
                tint="#30D158"
            />
        )
        expect(screen.getByText('\u22121')).toHaveStyle({ color: '#30D158' })
    })
})

describe('TrendChart', () => {
    it('draws with a fixed width', async () => {
        const { toJSON } = await renderUi(
            <TrendChart
                values={[1, 2, 3]}
                trend={{
                    from: { index: 0, value: 1 },
                    to: { index: 2, value: 3 },
                }}
                goalChanges={[1]}
                accessibilityLabel="3주 볼륨"
                width={300}
            />
        )
        expect(
            screen.getByRole('image', { name: '3주 볼륨' })
        ).toBeOnTheScreen()
        const json = JSON.stringify(toJSON())
        expect(json).toContain('RNSVGPath')
        expect(json).toContain('RNSVGLine')
    })

    it('measures its width from layout', async () => {
        const { toJSON } = await renderUi(
            <TrendChart values={[]} accessibilityLabel="없음" testID="tc" />
        )
        expect(JSON.stringify(toJSON())).not.toContain('RNSVGSvgView')
        await fireEvent(screen.getByTestId('tc'), 'layout', {
            nativeEvent: { layout: { width: 240, height: 120, x: 0, y: 0 } },
        })
        expect(JSON.stringify(toJSON())).toContain('RNSVGSvgView')
    })
})
