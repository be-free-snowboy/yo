import { screen } from '@testing-library/react-native'
import { renderUi } from '../../__tests__/render'
import { darkTheme } from '../../theme'
import {
    ActivityRing,
    ActivityRings,
    DEFAULT_RING_LABELS,
    describeRings,
    MiniRings,
} from '../rings'

describe('describeRings', () => {
    it('reads outer to inner with percentages', () => {
        expect(
            describeRings(
                { volume: 0.8, achievement: 1, consistency: 1.35 },
                DEFAULT_RING_LABELS
            )
        ).toBe('볼륨 80%, 달성 100%, 꾸준함 135%')
    })
})

describe('ActivityRing', () => {
    it('exposes progress as a percentage', async () => {
        await renderUi(
            <ActivityRing
                progress={0.42}
                accessibilityLabel="볼륨"
                kind="volume"
                testID="ring"
            />
        )
        const ring = screen.getByRole('progressbar', { name: '볼륨' })
        expect(ring).toHaveAccessibilityValue({
            now: 42,
            min: 0,
            max: 100,
            text: '42%',
        })
    })

    it('renders an overlapping lap statically past 100 %', async () => {
        const { toJSON } = await renderUi(
            <ActivityRing
                progress={1.5}
                animated={false}
                palette={darkTheme.colors.ring.consistency}
                size={80}
                strokeWidth={10}
                testID="ring"
            />
        )
        expect(screen.getByTestId('ring')).toHaveAccessibilityValue({
            now: 150,
        })
        // track + base arc + shadow + overflow arc + cap
        expect(JSON.stringify(toJSON()).match(/"r":/g)?.length).toBe(5)
    })

    it('renders only the track at zero progress', async () => {
        const { toJSON } = await renderUi(
            <ActivityRing progress={0} animated={false} size={60} />
        )
        expect(JSON.stringify(toJSON()).match(/"r":/g)?.length).toBe(1)
    })

    it('renders a single lap statically below 100 %', async () => {
        const { toJSON } = await renderUi(
            <ActivityRing progress={0.5} animated={false} size={60} />
        )
        expect(JSON.stringify(toJSON()).match(/"r":/g)?.length).toBe(2)
    })

    it('animates without errors, also with Reduce Motion', async () => {
        const { rerender } = await renderUi(<ActivityRing progress={0.3} />, {
            reduceMotion: true,
        })
        await rerender(<ActivityRing progress={2.2} />)
        expect(screen.getByRole('progressbar')).toHaveAccessibilityValue({
            now: 220,
        })
    })
})

describe('ActivityRings', () => {
    it('summarises the three rings for VoiceOver', async () => {
        await renderUi(
            <ActivityRings
                values={{ volume: 0.5, achievement: 0.75, consistency: 1 }}
                testID="rings"
            />
        )
        expect(screen.getByRole('image')).toHaveAccessibleName(
            '볼륨 50%, 달성 75%, 꾸준함 100%'
        )
    })

    it('accepts custom labels and geometry', async () => {
        await renderUi(
            <ActivityRings
                values={{ volume: 1, achievement: 1, consistency: 1 }}
                labels={{ volume: 'V', achievement: 'A', consistency: 'C' }}
                size={100}
                strokeWidth={8}
                gap={2}
                animated={false}
            />
        )
        expect(screen.getByRole('image')).toHaveAccessibleName(
            'V 100%, A 100%, C 100%'
        )
    })
})

describe('MiniRings', () => {
    it('is hidden from accessibility', async () => {
        await renderUi(
            <MiniRings
                values={{ volume: 1, achievement: 0.5, consistency: 0 }}
                testID="mini"
            />
        )
        expect(screen.queryByRole('image')).toBeNull()
        expect(
            screen.getByTestId('mini', { includeHiddenElements: true })
        ).toBeOnTheScreen()
        expect(screen.queryByTestId('mini')).toBeNull()
    })
})
