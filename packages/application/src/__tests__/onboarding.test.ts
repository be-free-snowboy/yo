import { describe, expect, it } from 'vitest'
import { FirstWeekPlanner } from '@yo/coach'
import { ExerciseLibrary } from '@yo/domain'
import { CompleteOnboarding } from '../onboarding/complete-onboarding'
import { createTestApplication } from '../testing'
import { FRIDAY, MONDAY, day, onboard } from './fixtures'

describe('CompleteOnboarding (spec "처음 시작")', () => {
    it('on a Friday builds the rest of this week from today and activates it', async () => {
        const t = createTestApplication()
        const result = await onboard(t)
        expect(result.plan.status).toBe('active')
        expect(result.plan.weekStart.toString()).toBe(MONDAY)
        // Friday and Sunday: the days before the user arrived stay empty (trial #2, M9).
        expect(result.plan.plannedDays()).toEqual(['fri', 'sun'])
        expect(result.exerciseCount).toBeGreaterThan(2)

        const plan = await t.repos.plans.activeOn(day(FRIDAY))
        expect(plan?.id).toBe(result.plan.id)
        const exercises = await t.repos.exercises.list()
        expect(exercises.map((e) => e.id)).toContain('ex.step-up')
        // Step-ups own a starter template; their first goal is in reps.
        const stepUp = exercises.find((e) => e.id === 'ex.step-up')
        expect(stepUp?.isMotionCapable()).toBe(true)
        const template = await t.repos.templates.latestFor(stepUp!.id)
        expect(template?.isStarter()).toBe(true)
        const goal = (await t.repos.setPieces.historyFor(stepUp!.id)).latest()
        expect(goal?.target.type).toBe('reps')
        expect(goal?.validFrom.toString()).toBe(MONDAY)
        expect(await t.repos.profile.get()).toBeDefined()
    })

    it('requires the "not medical advice" notice for rehabilitation and records when', async () => {
        const t = createTestApplication()
        const refused = await t.app.onboarding.execute({
            goal: 'rehab',
            availableDays: ['mon', 'fri'],
            timeZone: 'Asia/Seoul',
        })
        expect(!refused.ok && refused.error.code).toBe(
            'onboarding.medical_notice_required'
        )
        expect(await t.repos.profile.get()).toBeUndefined()

        const accepted = await onboard(t, {
            goal: 'rehab',
            availableDays: ['mon', 'fri'],
            medicalNoticeAccepted: true,
        })
        expect(accepted.profile.medicalNoticeAcceptedAt).toBe(t.clock.now())
    })

    it('runs once; settings change the profile afterwards', async () => {
        const t = createTestApplication()
        await onboard(t)
        const again = await t.app.onboarding.execute({
            goal: 'fitness',
            availableDays: ['mon'],
            timeZone: 'Asia/Seoul',
        })
        expect(!again.ok && again.error.code).toBe('onboarding.already_done')
    })

    it('rejects invalid answers and writes nothing', async () => {
        const t = createTestApplication()
        const result = await t.app.onboarding.execute({
            goal: 'fitness',
            availableDays: [],
            timeZone: 'Asia/Seoul',
        })
        expect(!result.ok && result.error.code).toBe('profile.days')
        expect(t.memory.writes).toBe(0)
    })

    it('rolls back when no safe exercise matches (nothing is half-written)', async () => {
        const t = createTestApplication()
        const onboarding = new CompleteOnboarding({
            uow: t.uow,
            clock: t.clock,
            ids: t.ids,
            planner: new FirstWeekPlanner(new ExerciseLibrary([])),
        })
        const result = await onboarding.execute({
            goal: 'fitness',
            availableDays: ['mon', 'fri'],
            timeZone: 'Asia/Seoul',
        })
        expect(!result.ok && result.error.code).toBe('planner.no_exercises')
        expect(await t.repos.profile.get()).toBeUndefined()
    })

    it('starts next week when no available day is left this week', async () => {
        const t = createTestApplication()
        t.clock.setLocal('2026-12-19', '10:00') // Saturday
        const result = await onboard(t, {
            availableDays: ['mon', 'wed', 'fri'],
        })
        expect(result.plan.weekStart.toString()).toBe('2026-12-21')
    })
})
