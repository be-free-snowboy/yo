import { toWorkoutActivityProps } from '../live-activity/workout-activity-props'

describe('toWorkoutActivityProps', () => {
    const base = {
        title: '플랭크',
        subtitle: '2/3세트',
        completedSets: 1,
        plannedSets: 6,
    }

    it('lets the OS count down a timed phase from now to its deadline', () => {
        expect(
            toWorkoutActivityProps(
                { ...base, phase: 'rest', endsAt: 31_000 },
                1_000
            )
        ).toEqual({
            title: '플랭크',
            subtitle: '2/3세트',
            phaseLabel: '휴식',
            tint: '#1EEAEF',
            progressText: '1/6세트',
            countFrom: 1_000,
            endsAt: 31_000,
        })
    })

    it('freezes the remaining time while paused', () => {
        const props = toWorkoutActivityProps(
            {
                ...base,
                phase: 'paused',
                endsAt: 31_000,
                pausedRemainingMs: 65_000,
            },
            1_000
        )
        expect(props.staticTime).toBe('1:05')
        expect(props.endsAt).toBeUndefined()
    })
})
