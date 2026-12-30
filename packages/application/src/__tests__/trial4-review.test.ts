import { describe, expect, it } from 'vitest'
import { createTestApplication } from '../testing'
import { seed, trained } from './fixtures'

describe('trial #4 — a long break never silences the coach (C1)', () => {
    it('ten weeks away: the review is still due and restarts this week', async () => {
        const t = createTestApplication()
        const seeded = await seed(
            t.repos,
            [{ key: 'squat', sets: 2, reps: 10 }],
            {
                date: '2026-10-05',
                days: ['mon', 'wed', 'fri'],
            }
        )
        await trained(t.repos, ['2026-10-05', '2026-10-07'], seeded.pieces, {
            rpe: 6,
        })
        t.clock.setLocal('2026-12-16', '08:00') // a Wednesday, 10 weeks later
        const today = (
            await t.app.today.execute({ cameraAvailable: false })
        ).unwrap()
        expect(today.reviewDue).toBe(true)

        const proposal = (await t.app.prepareReview.execute()).unwrap()
        expect(proposal.weekStart.toString()).toBe('2026-12-14')
        expect(proposal.plan.plannedDays()).toEqual(['wed', 'fri'])
        ;(await t.app.acceptReview.execute(proposal)).unwrap()
        const after = (
            await t.app.today.execute({ cameraAvailable: false })
        ).unwrap()
        expect(after.items.map((i) => i.exerciseId)).toEqual([
            seeded.exercises[0]!.id,
        ])
        expect(after.reviewDue).toBe(false)
    })
})

describe('trial #4 — a late review never counts days that had no plan (D1)', () => {
    it("Sunday's review done on Thursday: the week counts from today", async () => {
        const t = createTestApplication()
        const seeded = await seed(
            t.repos,
            [{ key: 'squat', sets: 2, reps: 10 }],
            {
                date: '2026-12-07',
                days: ['mon', 'wed', 'fri'],
            }
        )
        await trained(
            t.repos,
            ['2026-12-07', '2026-12-09', '2026-12-11'],
            seeded.pieces,
            { rpe: 6, achieved: () => 12 }
        )
        // Mon–Wed of the next week pass with no plan: nothing can be trained.
        t.clock.setLocal('2026-12-17', '08:00') // Thursday
        expect(
            (await t.app.today.execute({ cameraAvailable: false })).unwrap()
                .items
        ).toEqual([])
        const proposal = (await t.app.prepareReview.execute()).unwrap()
        expect(proposal.weekStart.toString()).toBe('2026-12-14')
        expect(proposal.plan.plannedDays()).toEqual(['fri'])
        expect(proposal.startsScheduleOn?.toString()).toBe('2026-12-17')
        expect(proposal.plan.rationale).toBe(
            '리뷰가 늦어져서 이번 주는 남은 날부터 해요.'
        )
        ;(await t.app.acceptReview.execute(proposal)).unwrap()

        // The user trains on the one day left, beating the new goal.
        const goal = proposal.newGoals[0]!
        expect(goal.amount).toBe(12)
        await trained(t.repos, ['2026-12-18'], [goal], {
            rpe: 6,
            achieved: (p) => p.amount + 2,
        })
        t.clock.setLocal('2026-12-20', '20:00')
        const next = (await t.app.prepareReview.execute()).unwrap()
        // Not "you trained 1 of 3 days": no consistency gate, no "fewer days".
        expect(next.review.adherence.ratio).toBe(1)
        expect(next.review.scheduleSuggestion).toBeUndefined()
        expect(next.review.diffs[0]?.decision.action).toBe('increase')
        // And the steady schedule comes back next week.
        expect(next.plan.plannedDays().length).toBeGreaterThan(1)
    })

    it('a review on the first day of the proposed week changes nothing', async () => {
        const t = createTestApplication()
        const seeded = await seed(
            t.repos,
            [{ key: 'squat', sets: 2, reps: 10 }],
            {
                date: '2026-12-07',
                days: ['mon', 'wed', 'fri'],
            }
        )
        await trained(t.repos, ['2026-12-07'], seeded.pieces, { rpe: 6 })
        t.clock.setLocal('2026-12-14', '07:00') // Monday
        const proposal = (await t.app.prepareReview.execute()).unwrap()
        expect(proposal.plan.plannedDays()).toEqual(['mon', 'wed', 'fri'])
        expect(proposal.startsScheduleOn).toBeUndefined()
    })
})

describe('trial #4 — a late review keeps the schedule the user chose (D1)', () => {
    it('two days a week, review late on Wednesday: the week after is two days again', async () => {
        const t = createTestApplication()
        const seeded = await seed(
            t.repos,
            [{ key: 'squat', sets: 2, reps: 10 }],
            { date: '2026-12-07', days: ['mon', 'fri'] }
        )
        await trained(t.repos, ['2026-12-07', '2026-12-11'], seeded.pieces, {
            rpe: 6,
        })
        t.clock.setLocal('2026-12-16', '08:00') // Wednesday of the next week
        const late = (await t.app.prepareReview.execute()).unwrap()
        expect(late.plan.plannedDays()).toEqual(['fri'])
        ;(await t.app.acceptReview.execute(late)).unwrap()
        await trained(
            t.repos,
            ['2026-12-18'],
            [(await t.repos.setPieces.get(late.plan.allSetPieceIds()[0]!))!],
            { rpe: 6 }
        )
        t.clock.setLocal('2026-12-20', '20:00')
        const next = (await t.app.prepareReview.execute()).unwrap()
        expect(next.plan.plannedDays()).toEqual(['mon', 'fri'])
    })
})
