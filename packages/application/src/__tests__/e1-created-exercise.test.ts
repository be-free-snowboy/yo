import { asId } from '@yo/domain'
import { describe, expect, it } from 'vitest'
import { SettingKeys } from '../shared/setting-keys'
import { createTestApplication } from '../testing'
import { seed, trained } from './fixtures'

async function weekWithNewExercise() {
    const t = createTestApplication()
    const seeded = await seed(t.repos, [{ key: 'squat', sets: 2, reps: 10 }], {
        date: '2026-12-14',
        days: ['mon', 'wed', 'fri'],
    })
    await trained(t.repos, ['2026-12-14', '2026-12-16'], seeded.pieces, {
        rpe: 6,
    })
    t.clock.setLocal('2026-12-17', '09:00')
    const created = (
        await t.app.createExercise.execute({
            name: '벽 짚고 팔굽혀펴기',
            icon: 'figure',
            modality: 'strength',
            muscles: [{ group: 'chest', weight: 1 }],
            goal: { sets: 2, seconds: 30, restSec: 30 },
        })
    ).unwrap()
    t.clock.setLocal('2026-12-20', '20:00')
    return { t, created }
}

describe('trial #4, E1 — a registered exercise reaches the plan', () => {
    it('the next review puts it on every training day with a reason', async () => {
        const { t, created } = await weekWithNewExercise()
        const proposal = (await t.app.prepareReview.execute()).unwrap()
        const diff = proposal.review.diffs.find(
            (d) => d.exerciseId === created.exercise.id
        )
        expect(diff?.decision).toMatchObject({ ruleId: 'added', action: 'add' })
        for (const day of proposal.plan.plannedDays())
            expect(proposal.plan.setPiecesOn(day)).toContain(created.goal.id)
        expect(proposal.feedback.perExercise.join('\n')).toContain(
            '벽 짚고 팔굽혀펴기: 새로 등록한 운동'
        )

        ;(await t.app.acceptReview.execute(proposal)).unwrap()
        expect(await t.repos.settings.get(SettingKeys.pendingExercises)).toBe(
            undefined
        )
        // Monday of next week: it is in today's program.
        t.clock.setLocal('2026-12-21', '09:00')
        const today = (
            await t.app.today.execute({ cameraAvailable: false })
        ).unwrap()
        expect(JSON.stringify(today)).toContain('벽 짚고 팔굽혀펴기')
    })

    it('keeping the current goals brings it in too', async () => {
        const { t, created } = await weekWithNewExercise()
        const proposal = (await t.app.prepareReview.execute()).unwrap()
        const kept = (await t.app.keepCurrentGoals.execute(proposal)).unwrap()
        for (const day of kept.plan.plannedDays())
            expect(kept.plan.setPiecesOn(day)).toContain(created.goal.id)
    })

    it('an exercise archived before the review is not added', async () => {
        const { t, created } = await weekWithNewExercise()
        ;(
            await t.app.archiveExercise.execute({
                exerciseId: created.exercise.id,
            })
        ).unwrap()
        const proposal = (await t.app.prepareReview.execute()).unwrap()
        expect(
            proposal.review.diffs.some(
                (d) => d.exerciseId === created.exercise.id
            )
        ).toBe(false)
    })

    it('archiving the only planned exercise moves to the new one, without a pain reason', async () => {
        const { t, created } = await weekWithNewExercise()
        t.clock.setLocal('2026-12-18', '09:00')
        ;(
            await t.app.archiveExercise.execute({
                exerciseId: asId('ex.squat'),
            })
        ).unwrap()
        t.clock.setLocal('2026-12-20', '20:00')
        const proposal = (await t.app.prepareReview.execute()).unwrap()
        expect(proposal.restart).toBeUndefined()
        expect(proposal.plan.allSetPieceIds()).toEqual([created.goal.id])
        expect(proposal.feedback.sentences.join(' ')).not.toContain('통증')
    })
})
