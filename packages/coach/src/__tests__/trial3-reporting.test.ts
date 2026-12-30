import { describe, expect, it } from 'vitest'
import { asId } from '@yo/domain'
import {
    WeeklyFeedbackComposer,
    changeSentence,
    type GoalDiff,
    type Rings,
    type WeeklyReview,
} from '../index'

const squat = asId<'Exercise'>('ex.squat')
const hold = (
    ruleId: string,
    after: GoalDiff['after'],
    changed = true
): GoalDiff => ({
    exerciseId: squat,
    name: '스쿼트',
    before: { sets: 3, target: { type: 'reps', reps: 10 } },
    ...(after ? { after } : {}),
    decision: { exerciseId: squat, ruleId, action: 'hold', reason: '' },
    changed,
})
const same = { exerciseId: squat, name: '스쿼트', sets: 3 }

describe('trial #3 — feedback sentences for held goals that changed shape', () => {
    it.each([
        [
            'template-removed',
            hold('template-removed', {
                ...same,
                target: { type: 'time', seconds: 30 },
            }),
            '다음 주에는 스쿼트를 30초 목표로 바꿔요.',
        ],
        [
            'user-edit',
            hold('user-edit', { ...same, target: { type: 'reps', reps: 12 } }),
            '다음 주에는 스쿼트 세트당 +2회로 해요.',
        ],
        [
            'unchanged',
            hold(
                'default-hold',
                { ...same, target: { type: 'reps', reps: 10 } },
                false
            ),
            '다음 주에도 스쿼트 같은 목표로 해요.',
        ],
    ] as const)('%s', (_, diff, sentence) => {
        expect(changeSentence(diff)).toBe(sentence)
    })

    it('names a rule-engine change before a held goal in the "change" sentence', () => {
        const bridge = asId<'Exercise'>('ex.glute-bridge')
        const increase: GoalDiff = {
            exerciseId: bridge,
            name: '글루트 브리지',
            before: { sets: 3, target: { type: 'reps', reps: 10 } },
            after: {
                exerciseId: bridge,
                name: '글루트 브리지',
                sets: 3,
                target: { type: 'reps', reps: 12 },
            },
            decision: {
                exerciseId: bridge,
                ruleId: 'increase',
                action: 'increase',
                reason: '',
            },
            changed: true,
        }
        const review = {
            adherence: {
                plannedDays: 3,
                trainedDays: 3,
                ratio: 1,
                trainedWeekdays: [],
            },
            diffs: [
                hold('template-removed', {
                    ...same,
                    target: { type: 'time', seconds: 30 },
                }),
                increase,
            ],
            weeks: [],
        } as unknown as WeeklyReview
        const rings = { achievement: 1, completedSets: 9 } as unknown as Rings
        const out = new WeeklyFeedbackComposer().compose(
            review,
            rings,
            new Map()
        )
        expect(out.sentences[2]).toBe(
            '다음 주에는 글루트 브리지 세트당 +2회로 올려요.'
        )
    })
})
