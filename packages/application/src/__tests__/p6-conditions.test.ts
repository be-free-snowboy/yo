import type { ExerciseId } from '@yo/domain'
import { describe, expect, it } from 'vitest'
import type { ReviewProposal } from '../review/prepare-weekly-review'
import { createTestApplication, type TestApplication } from '../testing'
import { seed, trained } from './fixtures'

/**
 * Trial #5 P6: sore areas and equipment changed in 설정 reach the next weekly review,
 * as the screen promises ("바꾸면 다음 주 계획부터 반영돼요").
 */
/** Exercise ids a proposal plans, new goal versions included (not saved yet). */
async function exercisesIn(
    t: TestApplication,
    proposal: ReviewProposal
): Promise<ExerciseId[]> {
    const ids = new Set<ExerciseId>()
    for (const id of proposal.plan.allSetPieceIds()) {
        const piece =
            proposal.newGoals.find((g) => g.id === id) ??
            (await t.repos.setPieces.get(id))
        if (piece) ids.add(piece.exerciseId)
    }
    return [...ids].toSorted()
}

describe('P6: 설정 conditions reach the next review', () => {
    async function squatsAndPlanks() {
        const t = createTestApplication()
        const seeded = await seed(
            t.repos,
            [
                { key: 'squat', sets: 2, reps: 10 },
                { key: 'plank', sets: 2, seconds: 30 },
            ],
            { date: '2026-12-14', days: ['mon', 'wed', 'fri'] }
        )
        // Every set met with reps to spare: without P6 squats would go up.
        await trained(
            t.repos,
            ['2026-12-14', '2026-12-16', '2026-12-18'],
            seeded.pieces,
            {
                rpe: 6,
                achieved: (p) => (p.target.type === 'reps' ? 12 : 35),
            }
        )
        t.clock.setLocal('2026-12-19', '10:00')
        return t
    }

    it('a sore knee added in 설정 takes squats out, with its own reason and no pain wording', async () => {
        const t = await squatsAndPlanks()
        ;(
            await t.app.updatePreferences.execute({ soreAreas: ['knee'] })
        ).unwrap()
        t.clock.setLocal('2026-12-20', '20:00')
        const proposal = (await t.app.prepareReview.execute()).unwrap()
        const squat = proposal.review.diffs.find(
            (d) => d.exerciseId === 'ex.squat'
        )
        expect(squat?.decision).toMatchObject({
            ruleId: 'sore-area',
            action: 'remove',
        })
        expect(await exercisesIn(t, proposal)).toEqual(['ex.plank'])
        expect(proposal.feedback.sentences.join(' ')).not.toContain('통증')
        expect(proposal.feedback.perExercise.join('\n')).toContain(
            '스쿼트: 목표 달성, 다음 주 무릎 부담으로 빠짐'
        )

        // Keeping the current goals does not bring squats back.
        const kept = (await t.app.keepCurrentGoals.execute(proposal)).unwrap()
        const keptPieces = await Promise.all(
            kept.plan.allSetPieceIds().map((id) => t.repos.setPieces.get(id))
        )
        expect(keptPieces.some((p) => p?.exerciseId === 'ex.squat')).toBe(false)
    })

    it('a sore lower back that empties the plan restarts without saying pain', async () => {
        const t = await squatsAndPlanks()
        ;(
            await t.app.updatePreferences.execute({
                soreAreas: ['lowerBack'],
            })
        ).unwrap()
        t.clock.setLocal('2026-12-20', '20:00')
        const proposal = (await t.app.prepareReview.execute()).unwrap()
        expect(proposal.restart?.reason).toBe(
            '계획에 남은 운동이 없어요. 가벼운 운동으로 다시 짤게요.'
        )
        const exercises = await Promise.all(
            (await exercisesIn(t, proposal)).map(
                async (id) =>
                    proposal.newExercises.find((e) => e.id === id) ??
                    (await t.repos.exercises.get(id))
            )
        )
        expect(exercises.length).toBeGreaterThan(0)
        for (const e of exercises)
            expect(e?.isContraindicatedFor(['lowerBack'])).toBe(false)
    })
})
