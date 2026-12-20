import { GENERIC_ERROR, errorMessage } from '../../copy/error-copy'
import { formatDose, formatSeconds, formatTarget, percent } from '../format'
import { OnboardingDraft } from '../onboarding-draft'

describe('errorMessage', () => {
    it('maps stable codes, then code families, then a generic sentence', () => {
        expect(errorMessage({ code: 'workout.nothing_today' })).toBe(
            '오늘은 계획된 운동이 없어요.'
        )
        expect(errorMessage({ code: 'backup.missing_reference' })).toContain(
            '아무것도 바뀌지 않았어요'
        )
        expect(errorMessage({ code: 'something.new' })).toBe(GENERIC_ERROR)
    })
})

describe('format', () => {
    it('writes doses the way the spec does', () => {
        expect(formatTarget({ type: 'reps', reps: 15 })).toBe('15회')
        expect(formatSeconds(40)).toBe('40초')
        expect(formatSeconds(90)).toBe('1분 30초')
        expect(formatSeconds(120)).toBe('2분')
        expect(formatDose(3, { type: 'time', seconds: 40 })).toBe(
            '3세트 × 40초'
        )
        expect(percent(1.234)).toBe('123%')
    })
})

describe('OnboardingDraft', () => {
    it('moves page by page and only past a page that has its answer', () => {
        let draft = OnboardingDraft.start().next()
        expect(draft.step).toBe('goal')
        expect(draft.canAdvance).toBe(false)
        draft = draft.withGoal('fitness').next()
        expect(draft.canAdvance).toBe(false)
        draft = draft
            .toggleDay('fri')
            .toggleDay('mon')
            .toggleDay('fri')
            .toggleDay('wed')
        expect(draft.days).toEqual(['mon', 'wed'])
        expect(draft.previous().step).toBe('goal')
        expect(draft.answers('Asia/Seoul')).toMatchObject({
            goal: 'fitness',
            availableDays: ['mon', 'wed'],
            timeZone: 'Asia/Seoul',
            medicalNoticeAccepted: false,
        })
    })

    it('a rehabilitation start waits for the notice to be accepted', () => {
        const notice = (goal: 'rehab' | 'fitness') => {
            let draft = OnboardingDraft.start().next().withGoal(goal).next()
            draft = draft.toggleDay('mon')
            while (draft.step !== 'notice') draft = draft.next()
            return draft
        }
        expect(notice('fitness').canAdvance).toBe(true)
        const rehab = notice('rehab')
        expect(rehab.canAdvance).toBe(false)
        expect(rehab.toggleNotice().canAdvance).toBe(true)
    })
})
