import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Phone } from '../harness/phone'
import { answerMorningPain, ex, itemIds, ok, today } from '../harness/screens'
import { workout } from '../harness/workout'

/**
 * Final trial, F1 — P3 across the week boundary. A workout on the week's last day is
 * answered "red" only the next morning, after the review of that week was accepted (it
 * is due that same evening). Red still means stop: the exercises are held back in the
 * new week, and its review takes them out with the pain reason, like any red one.
 */
describe('journey: red pain the morning after the last day of the week', () => {
    let phone: Phone
    const GOOD = { sleep: 1, fatigue: 1, pain: 0 } as const
    beforeAll(async () => {
        phone = await Phone.open({
            name: 'late',
            date: '2026-12-07',
            time: '07:00',
        })
    })
    afterAll(async () => phone.close())

    it('Sun 12-13 — trains on the last day, then accepts the review that evening', async () => {
        ok(
            await phone.app.onboarding.execute({
                goal: 'fitness',
                availableDays: ['wed', 'sun'],
                equipment: ['mat'],
                timeZone: 'Asia/Seoul',
            })
        )
        phone.at('2026-12-09', '19:00')
        let record = await workout(phone, {
            cameraAvailable: true,
            readiness: GOOD,
        })
        ok(
            await phone.app.workoutSummary.execute({
                sessionId: record.sessionId,
                painAfter: 0,
                rpe: 5,
            })
        )
        phone.at('2026-12-10', '08:00')
        await answerMorningPain(phone, 0)
        phone.at('2026-12-13', '18:00')
        record = await workout(phone, {
            cameraAvailable: true,
            readiness: GOOD,
        })
        ok(
            await phone.app.workoutSummary.execute({
                sessionId: record.sessionId,
                painAfter: 1,
                rpe: 5,
            })
        )
        phone.at('2026-12-13', '20:00')
        expect((await today(phone)).reviewDue).toBe(true)
        const proposal = ok(await phone.app.prepareReview.execute({}))
        expect(
            proposal.review.diffs.some((d) => d.decision.action === 'increase')
        ).toBe(true)
        ok(await phone.app.acceptReview.execute(proposal))
    })

    it('Mon 12-14 — the morning answer is red: nothing of that workout is offered this week', async () => {
        phone.at('2026-12-14', '08:00')
        const due = (await today(phone)).morningPainDue
        expect(due).toHaveLength(1)
        const verdict = ok(
            await phone.app.morningPain.execute({ sessionId: due[0]!, pain: 7 })
        )
        expect(verdict.verdict.light).toBe('red')
        phone.at('2026-12-16', '19:00')
        const wednesday = await today(phone)
        expect(itemIds(wednesday)).toEqual([])
        expect(wednesday.painPaused.map((p) => p.exerciseId)).toEqual([
            'ex.march',
            'ex.squat',
            'ex.glute-bridge',
            'ex.bird-dog',
        ])
        // A pause the coach made is not a missed set.
        expect(wednesday.weekRings?.plannedSets).toBe(0)
    })

    it('Sun 12-20 — the review takes them out for pain and says to see a professional', async () => {
        phone.at('2026-12-20', '20:00')
        const proposal = ok(await phone.app.prepareReview.execute({}))
        expect(
            proposal.review.diffs.map((d) => [d.exerciseId, d.decision.ruleId])
        ).toEqual(
            ['march', 'squat', 'glute-bridge', 'bird-dog'].map((k) => [
                ex(k),
                'pain-red',
            ])
        )
        expect(proposal.restart).toBeDefined()
        expect(proposal.restart?.excluded.toSorted()).toEqual([
            'ex.bird-dog',
            'ex.glute-bridge',
            'ex.march',
            'ex.squat',
        ])
    })
})
