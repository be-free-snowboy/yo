import { describe, expect, it } from 'vitest'
import { asId } from '@yo/domain'
import { ACTION_PLAN_ID_PREFIX } from '../action-plans/action-plans'
import { createTestApplication } from '../testing'
import { onboard } from './fixtures'

describe('action plans (실행 계획, P1)', () => {
    it('schedules a reminder for each upcoming local occurrence in the profile time zone', async () => {
        const t = createTestApplication() // Friday 2026-12-18 09:00 KST
        await onboard(t)
        const plan = (
            await t.app.createActionPlan.execute({
                weekday: 'fri',
                time: '19:30',
                place: '거실',
            })
        ).unwrap()
        const reminders = t.notifications.withPrefix(ACTION_PLAN_ID_PREFIX)
        // Today 19:30 is still ahead; then the next two Fridays within the horizon.
        expect(reminders.map((r) => r.id)).toEqual([
            `${ACTION_PLAN_ID_PREFIX}.${plan.id}.2026-12-18`,
            `${ACTION_PLAN_ID_PREFIX}.${plan.id}.2026-12-25`,
            `${ACTION_PLAN_ID_PREFIX}.${plan.id}.2027-01-01`,
        ])
        expect(reminders[0]?.at).toBe(Date.UTC(2026, 11, 18, 10, 30))
        expect(reminders[0]?.body).toContain('거실에서')
        expect(t.time.calls[0]).toEqual({
            date: '2026-12-18',
            time: '19:30',
            timeZone: 'Asia/Seoul',
        })
        expect((await t.app.actionPlans.execute()).unwrap()).toHaveLength(1)
    })

    it('a time already past today starts from next week', async () => {
        const t = createTestApplication()
        await onboard(t)
        await t.app.createActionPlan.execute({
            weekday: 'fri',
            time: '08:00',
            place: '',
        })
        expect(
            t.notifications.withPrefix(ACTION_PLAN_ID_PREFIX)[0]?.id
        ).toContain('2026-12-25')
    })

    it('update and delete re-plan; disabled plans are silent', async () => {
        const t = createTestApplication()
        await onboard(t)
        const plan = (
            await t.app.createActionPlan.execute({
                weekday: 'mon',
                time: '07:00',
                place: '공원',
            })
        ).unwrap()
        const updated = (
            await t.app.updateActionPlan.execute({
                id: plan.id,
                weekday: 'tue',
                time: '07:00',
                place: '공원',
                enabled: false,
            })
        ).unwrap()
        expect(updated.enabled).toBe(false)
        expect(t.notifications.withPrefix(ACTION_PLAN_ID_PREFIX)).toEqual([])
        await t.app.updateActionPlan.execute({
            id: plan.id,
            weekday: 'tue',
            time: '07:00',
            place: '공원',
        })
        expect(t.notifications.withPrefix(ACTION_PLAN_ID_PREFIX)).toHaveLength(
            2
        )
        await t.app.deleteActionPlan.execute({ id: plan.id })
        expect(t.notifications.withPrefix(ACTION_PLAN_ID_PREFIX)).toEqual([])
        expect((await t.app.actionPlans.execute()).unwrap()).toEqual([])
    })

    it('rejects invalid input and unknown plans', async () => {
        const t = createTestApplication()
        await onboard(t)
        expect(
            (
                await t.app.createActionPlan.execute({
                    weekday: 'xyz',
                    time: '07:00',
                    place: '',
                })
            ).ok
        ).toBe(false)
        expect(
            (
                await t.app.createActionPlan.execute({
                    weekday: 'mon',
                    time: '25:00',
                    place: '',
                })
            ).ok
        ).toBe(false)
        const missing = await t.app.updateActionPlan.execute({
            id: asId('ap.none'),
            weekday: 'mon',
            time: '07:00',
            place: '',
        })
        expect(!missing.ok && missing.error.code).toBe(
            'app.action_plan_not_found'
        )
        const plan = (
            await t.app.createActionPlan.execute({
                weekday: 'mon',
                time: '07:00',
                place: '',
            })
        ).unwrap()
        expect(
            (
                await t.app.updateActionPlan.execute({
                    id: plan.id,
                    weekday: 'mon',
                    time: '7',
                    place: '',
                })
            ).ok
        ).toBe(false)
    })

    it('reschedules on app start; without a profile there is nothing to remind', async () => {
        const t = createTestApplication()
        expect((await t.app.rescheduleReminders.execute()).unwrap()).toEqual([])
        await onboard(t)
        await t.app.createActionPlan.execute({
            weekday: 'sat',
            time: '10:00',
            place: '',
        })
        t.notifications.pending.clear()
        const planned = (await t.app.rescheduleReminders.execute()).unwrap()
        expect(planned).toHaveLength(2)
        expect(t.notifications.withPrefix(ACTION_PLAN_ID_PREFIX)).toHaveLength(
            2
        )
    })
})
