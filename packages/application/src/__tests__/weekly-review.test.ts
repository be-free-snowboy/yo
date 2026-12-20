import { LlmError } from '@yo/ai'
import { Result, SetPiece, WeekPlan, asId } from '@yo/domain'
import { describe, expect, it } from 'vitest'
import { SettingKeys } from '../shared/setting-keys'
import {
    FakeLlmClientFactory,
    ScriptedLlmClient,
    createTestApplication,
    type TestApplication,
} from '../testing'
import { day, library, seed, trained } from './fixtures'

const WEEK = ['2026-12-14', '2026-12-16', '2026-12-18'] as const

/** A week of squats (3 × 10) and planks (2 × 30 s) on Mon/Wed/Fri, reviewed on Sunday. */
async function reviewedWeek(
    t: TestApplication,
    options: Parameters<typeof trained>[3] = {}
) {
    const seeded = await seed(
        t.repos,
        [
            { key: 'squat', sets: 3, reps: 10, restSec: 60 },
            { key: 'plank', sets: 2, seconds: 30, restSec: 30 },
        ],
        { date: '2026-12-14', days: ['mon', 'wed', 'fri'] }
    )
    await trained(t.repos, WEEK, seeded.pieces, {
        achieved: (p) => (p.target.type === 'reps' ? 12 : 30),
        rpe: 7,
        ...options,
    })
    t.clock.setLocal('2026-12-20', '20:00')
    return seeded
}

describe('PrepareWeeklyReview (주간 리뷰)', () => {
    it('is due on the last day of the plan week, not before', async () => {
        const t = createTestApplication()
        await reviewedWeek(t)
        t.clock.setLocal('2026-12-18', '20:00')
        const early = await t.app.prepareReview.execute()
        expect(!early.ok && early.error.code).toBe('review.not_due')
        t.clock.setLocal('2026-12-20', '20:00')
        expect(
            (await t.app.today.execute({ cameraAvailable: false })).unwrap()
                .reviewDue
        ).toBe(true)
        expect((await t.app.prepareReview.execute()).ok).toBe(true)
    })

    it('proposes next week with explained changes and stores nothing yet', async () => {
        const t = createTestApplication()
        await reviewedWeek(t)
        const before = t.memory.writes
        const proposal = (await t.app.prepareReview.execute()).unwrap()
        expect(t.memory.writes).toBe(before)
        expect(proposal.source).toBe('rules')
        expect(proposal.weekStart.toString()).toBe('2026-12-21')
        expect(proposal.plan.status).toBe('proposed')
        expect(proposal.plan.plannedDays()).toEqual(['mon', 'wed', 'fri'])
        const squat = proposal.review.diffs.find(
            (d) => d.exerciseId === 'ex.squat'
        )
        expect(squat?.decision.action).toBe('increase')
        expect(squat?.decision.reason.length).toBeGreaterThan(0)
        expect(proposal.newGoals.length).toBeGreaterThan(0)
        expect(
            proposal.newGoals.every(
                (g) => g.validFrom.toString() === '2026-12-21'
            )
        ).toBe(true)
        expect(proposal.feedback.sentences).toHaveLength(3)
        expect(proposal.rings.consistency).toBe(1)
        expect(proposal.aiFallback).toBeUndefined()
    })

    it('keeps the user’s own edit for next week (edit, then prepare again)', async () => {
        const t = createTestApplication()
        await reviewedWeek(t)
        await t.app.editGoal.execute({
            exerciseId: asId('ex.squat'),
            target: { type: 'reps', reps: 11 },
            effectiveFrom: day('2026-12-21'),
        })
        const proposal = (await t.app.prepareReview.execute()).unwrap()
        const squat = proposal.review.diffs.find(
            (d) => d.exerciseId === 'ex.squat'
        )
        expect(squat?.decision.ruleId).toBe('user-edit')
        expect(squat?.after?.target).toEqual({ type: 'reps', reps: 11 })
    })

    it('needs a profile', async () => {
        const t = createTestApplication()
        const r = await t.app.prepareReview.execute()
        expect(!r.ok && r.error.code).toBe('app.not_onboarded')
    })
})

describe('AcceptWeeklyReview', () => {
    it('stores the new goal versions, activates next week and archives this one atomically', async () => {
        const t = createTestApplication()
        const { plan } = await reviewedWeek(t)
        const proposal = (await t.app.prepareReview.execute()).unwrap()
        const decision = (await t.app.acceptReview.execute(proposal)).unwrap()
        expect(decision.plan.status).toBe('active')
        expect(decision.storedGoals).toBe(proposal.newGoals.length)
        expect(decision.offerBackup).toEqual({})
        expect((await t.repos.plans.get(plan.id))?.status).toBe('archived')
        expect((await t.repos.plans.activeOn(day('2026-12-21')))?.id).toBe(
            proposal.plan.id
        )
        const history = await t.repos.setPieces.historyFor(asId('ex.squat'))
        expect(
            history.all().map((v) => [v.revision, v.validFrom.toString()])
        ).toEqual([
            [1, '2026-12-14'],
            [2, '2026-12-21'],
        ])
        // Decided once: the review is no longer due and the same proposal is stale.
        expect(
            (await t.app.today.execute({ cameraAvailable: false })).unwrap()
                .reviewDue
        ).toBe(false)
        const again = await t.app.acceptReview.execute(proposal)
        expect(!again.ok && again.error.code).toBe('review.stale')
        // The archived week still governs its own days in reports.
        expect(
            (await t.app.today.execute({ cameraAvailable: false })).unwrap()
                .planId
        ).toBe(plan.id)
    })

    it('offers a backup with the age of the last one', async () => {
        const t = createTestApplication()
        await reviewedWeek(t)
        await t.repos.settings.set(SettingKeys.lastBackupAt, '1234')
        const proposal = (await t.app.prepareReview.execute()).unwrap()
        const decision = (await t.app.acceptReview.execute(proposal)).unwrap()
        expect(decision.offerBackup).toEqual({ lastExportedAt: 1234 })
    })

    it('refuses when next week was already decided, writing nothing', async () => {
        const t = createTestApplication()
        await reviewedWeek(t)
        const proposal = (await t.app.prepareReview.execute()).unwrap()
        const other = (await t.app.prepareReview.execute()).unwrap()
        await t.app.acceptReview.execute(other)
        // Re-activate the reviewed plan to reach the second guard.
        const reviewed = (await t.repos.plans.get(proposal.reviewedPlanId))!
        await t.repos.plans.save(
            WeekPlan.create({
                ...reviewed.toProps(),
                status: 'active',
            }).unwrap()
        )
        const goalsBefore = t.memory.allSetPieces().length
        const r = await t.app.acceptReview.execute(proposal)
        expect(!r.ok && r.error.code).toBe('review.already_decided')
        expect(t.memory.allSetPieces()).toHaveLength(goalsBefore)
    })
})

describe('KeepCurrentGoals (거절: keep this week’s goals)', () => {
    it('repeats the layout with the goals in effect and stores no new version', async () => {
        const t = createTestApplication()
        const { pieces } = await reviewedWeek(t)
        const proposal = (await t.app.prepareReview.execute()).unwrap()
        const decision = (
            await t.app.keepCurrentGoals.execute(proposal)
        ).unwrap()
        expect(decision.storedGoals).toBe(0)
        expect(decision.plan.weekStart.toString()).toBe('2026-12-21')
        expect(decision.plan.days.mon).toEqual(pieces.map((p) => p.id))
        expect(
            (await t.repos.setPieces.historyFor(asId('ex.squat'))).all()
        ).toHaveLength(1)
    })

    it('never brings back an exercise the pain light removed (P3)', async () => {
        const t = createTestApplication()
        await reviewedWeek(t, { light: 'red', painful: ['ex.squat'] })
        const proposal = (await t.app.prepareReview.execute()).unwrap()
        const removed = proposal.review.diffs.find(
            (d) => d.exerciseId === 'ex.squat'
        )
        expect(removed?.decision.action).toBe('remove')
        const decision = (
            await t.app.keepCurrentGoals.execute(proposal)
        ).unwrap()
        expect(decision.plan.days.mon).toEqual(['sp.plank.1'])
    })

    it('converts a reps goal whose template was removed', async () => {
        const t = createTestApplication()
        await reviewedWeek(t)
        const proposal = (await t.app.prepareReview.execute()).unwrap()
        // The template is removed after the review was prepared, with a future reps goal left.
        await t.app.editGoal.execute({
            exerciseId: asId('ex.squat'),
            target: { type: 'reps', reps: 9 },
            effectiveFrom: day('2026-12-21'),
        })
        const squat = (await t.repos.exercises.get(asId('ex.squat')))!
        await t.repos.exercises.save(squat.withoutMotionTemplate())
        const decision = (
            await t.app.keepCurrentGoals.execute(proposal)
        ).unwrap()
        expect(decision.storedGoals).toBe(1)
        const history = await t.repos.setPieces.historyFor(asId('ex.squat'))
        expect(history.currentAt(day('2026-12-21'))?.target.type).toBe('time')
    })
})

describe('AI week planning (optional; never above the rule engine)', () => {
    const answer = {
        days: [
            { weekday: 'mon', exercises: ['e1', 'e2'] },
            { weekday: 'wed', exercises: ['e2', 'e1'] },
            { weekday: 'sun', exercises: ['e1', 'e2'] },
        ],
        changes: [{ ref: 'e1', reason: '잘했어요, 조금 늘려요.' }],
        weeklyFeedback: {
            result: '세 번 모두 해냈어요.',
            strength: '스쿼트가 안정적이에요.',
            change: '다음 주는 일요일에 해요.',
        },
    }

    async function connected(client: ScriptedLlmClient) {
        const factory = new FakeLlmClientFactory(client)
        const t = createTestApplication({ llm: factory })
        await reviewedWeek(t)
        await t.repos.settings.set(SettingKeys.aiProvider, 'openrouter')
        await t.repos.settings.set(SettingKeys.aiModel, 'some/model')
        return { t, factory }
    }

    it('uses the sanitized AI plan and its words when the model answers well', async () => {
        const client = new ScriptedLlmClient('openrouter', [
            Result.ok({ json: answer, model: 'some/model' }),
        ])
        const { t, factory } = await connected(client)
        const proposal = (await t.app.prepareReview.execute()).unwrap()
        expect(factory.created).toEqual([
            { provider: 'openrouter', model: 'some/model' },
        ])
        expect(proposal.source).toBe('ai')
        expect(proposal.plan.plannedDays()).toEqual(['mon', 'wed', 'sun'])
        expect(proposal.feedback.sentences[2]).toBe('다음 주는 일요일에 해요.')
        expect(proposal.aiReasons.get(asId('ex.squat'))).toBe(
            '잘했어요, 조금 늘려요.'
        )
        // The model only sees aggregates: never a pain score, an id or a time zone.
        const sent = client.requests[0]!.user
        expect(sent).not.toContain('Asia/Seoul')
        expect(sent).not.toContain('ex.squat')
        // Accepting stores the rule engine's goals with the AI's placement.
        const decision = (await t.app.acceptReview.execute(proposal)).unwrap()
        expect(decision.plan.plannedDays()).toEqual(['mon', 'wed', 'sun'])
    })

    it('falls back to the rule engine when the model fails', async () => {
        const client = new ScriptedLlmClient('openrouter', [
            Result.err(new LlmError('network')),
        ])
        const { t } = await connected(client)
        const proposal = (await t.app.prepareReview.execute()).unwrap()
        expect(proposal.source).toBe('rules')
        expect(proposal.aiFallback).toBe('llm_failed')
        expect(proposal.plan.plannedDays()).toEqual(['mon', 'wed', 'fri'])
    })

    it('is skipped when asked, or when no provider is configured', async () => {
        const client = new ScriptedLlmClient('openrouter', [])
        const { t } = await connected(client)
        expect(
            (await t.app.prepareReview.execute({ useAi: false })).unwrap()
                .source
        ).toBe('rules')
        await t.repos.settings.set(SettingKeys.aiProvider, 'nonsense')
        expect((await t.app.prepareReview.execute()).unwrap().source).toBe(
            'rules'
        )
        expect(client.requests).toEqual([])
    })
})

describe('restart week (every exercise stopped for pain)', () => {
    it('builds a gentle week without the painful exercises, reusing known exercises as new versions', async () => {
        const t = createTestApplication()
        // Squat and march trained; both hurt (red, unanswered → whole session).
        const seeded = await seed(
            t.repos,
            [
                { key: 'squat', sets: 3, reps: 10 },
                { key: 'march', sets: 2, seconds: 120 },
            ],
            { date: '2026-12-14', days: ['mon', 'wed', 'fri'] }
        )
        await trained(t.repos, WEEK, seeded.pieces, { light: 'red' })
        t.clock.setLocal('2026-12-20', '20:00')
        const proposal = (await t.app.prepareReview.execute()).unwrap()
        expect(proposal.restart?.excluded).toEqual(['ex.squat', 'ex.march'])
        const scheduled = new Set(
            proposal.newGoals
                .filter((g) => proposal.plan.allSetPieceIds().includes(g.id))
                .map((g) => g.exerciseId)
        )
        expect(scheduled.has(asId('ex.squat'))).toBe(false)
        expect(scheduled.has(asId('ex.march'))).toBe(false)
        expect(proposal.plan.allSetPieceIds().length).toBeGreaterThan(0)
        expect(proposal.plan.weekStart.toString()).toBe('2026-12-21')
        expect(proposal.feedback.sentences[2]).toBe(proposal.restart?.reason)
        // Step-ups are new to this user: their exercise and starter template come along.
        expect(proposal.newExercises.map((e) => e.id)).toContain('ex.step-up')
        expect(
            proposal.newTemplates.some((tpl) => tpl.exerciseId === 'ex.step-up')
        ).toBe(true)
        const decision = (await t.app.acceptReview.execute(proposal)).unwrap()
        expect(decision.plan.allSetPieceIds()).toEqual(
            proposal.plan.allSetPieceIds()
        )
        expect(await t.repos.exercises.get(asId('ex.step-up'))).toBeDefined()
    })

    it('a known exercise in the restart week gets a new goal version, not a second first one', async () => {
        const t = createTestApplication()
        const seeded = await seed(
            t.repos,
            [{ key: 'squat', sets: 3, reps: 10 }],
            {
                date: '2026-12-14',
                days: ['mon', 'wed'],
            }
        )
        // Glute bridges were added earlier as a timer exercise (no template).
        const bridge = library.instantiate('glute-bridge').unwrap()
        await t.repos.exercises.save(bridge)
        await t.repos.setPieces.save(
            SetPiece.forTime(asId('sp.bridge'), bridge, 30, {
                sets: 2,
                restSec: 30,
                validFrom: day('2026-12-14'),
                source: 'user',
            }).unwrap()
        )
        await trained(t.repos, ['2026-12-14'], seeded.pieces, { light: 'red' })
        t.clock.setLocal('2026-12-20', '20:00')
        const proposal = (await t.app.prepareReview.execute()).unwrap()
        expect(proposal.restart).toBeDefined()
        const goal = proposal.newGoals.find(
            (g) => g.exerciseId === 'ex.glute-bridge'
        )
        // Revision 2 of the user's own history; reps become time without a template.
        expect(goal).toMatchObject({
            revision: 2,
            supersedes: 'sp.bridge',
            source: 'rule',
        })
        expect(goal?.target.type).toBe('time')
        expect(proposal.newExercises.map((e) => e.id)).not.toContain(
            'ex.glute-bridge'
        )
        expect((await t.app.acceptReview.execute(proposal)).ok).toBe(true)
    })
})
