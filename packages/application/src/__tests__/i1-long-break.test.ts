import { Targets } from '@yo/domain'
import { describe, expect, it } from 'vitest'
import { createTestApplication } from '../testing'
import { seed, trained } from './fixtures'

/**
 * Trial #4 I1: after three or more weeks without training, the week back starts at the
 * recovery level with its own reason, not at the old dose.
 */
describe('I1: a long break resumes gently', () => {
    async function awayFrom(lastTrained: string, today: string) {
        const t = createTestApplication()
        const seeded = await seed(
            t.repos,
            [{ key: 'squat', sets: 2, reps: 10 }],
            { date: '2026-11-30', days: ['mon', 'wed'] }
        )
        await trained(t.repos, ['2026-11-30', lastTrained], seeded.pieces, {
            rpe: 6,
        })
        t.clock.setLocal(today, '08:00')
        return { t, proposal: (await t.app.prepareReview.execute()).unwrap() }
    }

    it('ten weeks away: the recovery dose, said plainly', async () => {
        const { t, proposal } = await awayFrom('2026-12-02', '2027-02-10')
        const squat = proposal.review.diffs.find(
            (d) => d.exerciseId === 'ex.squat'
        )
        expect(squat?.decision.ruleId).toBe('long-break')
        // 2 × 10 → 2 × 7 (one set would halve a 2-set goal).
        expect(squat?.after?.sets).toBe(2)
        expect(squat?.after && Targets.amount(squat.after.target)).toBe(7)
        expect(proposal.feedback.sentences.join(' ')).toContain(
            '오래 쉬었으니 스쿼트를 가볍게 다시 시작해요.'
        )
        const decided = (await t.app.acceptReview.execute(proposal)).unwrap()
        expect(decided.plan.weekStart.toString()).toBe('2027-02-08')
    })

    it('two weeks away keeps the old dose', async () => {
        const { proposal } = await awayFrom('2026-12-02', '2026-12-16')
        const squat = proposal.review.diffs.find(
            (d) => d.exerciseId === 'ex.squat'
        )
        expect(squat?.decision.ruleId).not.toBe('long-break')
    })

    it('a new user who has not trained yet is not away', async () => {
        const t = createTestApplication()
        await seed(t.repos, [{ key: 'squat', sets: 2, reps: 10 }], {
            date: '2026-12-14',
            days: ['mon', 'wed'],
        })
        t.clock.setLocal('2026-12-20', '20:00')
        const proposal = (await t.app.prepareReview.execute()).unwrap()
        expect(proposal.review.diffs[0]?.decision.ruleId).not.toBe('long-break')
    })
})
