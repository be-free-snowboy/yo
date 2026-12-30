import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Phone } from '../harness/phone'
import { ok, today } from '../harness/screens'
import { workout } from '../harness/workout'

/**
 * Final trial, F4 — P1/P2: a busy person misses Monday. On Tuesday, a day without a
 * plan, 오늘 used to say only "쉬는 날" with no way to move. It now offers Monday's
 * workout, which the rings and the review count as making up the missed day.
 */
describe('journey: a missed planned day is made up the next day', () => {
    let phone: Phone
    beforeAll(async () => {
        phone = await Phone.open({
            name: 'makeup',
            date: '2026-12-07',
            time: '07:00',
        })
        ok(
            await phone.app.onboarding.execute({
                goal: 'fitness',
                availableDays: ['mon', 'wed', 'fri'],
                equipment: ['mat'],
                timeZone: 'Asia/Seoul',
            })
        )
    })
    afterAll(async () => phone.close())

    it('Tue 12-08 — Monday was missed: its workout is offered and counts', async () => {
        phone.at('2026-12-08', '19:00')
        const tuesday = await today(phone)
        expect(tuesday.items).toEqual([])
        expect(tuesday.makeUp).toMatchObject({ day: 'mon' })
        expect(tuesday.makeUp!.estimatedSeconds).toBeGreaterThan(0)
        const readiness = ok(
            await phone.app.checkReadiness.execute({
                sleep: 1,
                fatigue: 1,
                pain: 0,
                cameraAvailable: true,
                planDay: 'mon',
            })
        )
        expect(readiness.items.length).toBeGreaterThan(0)
        const record = await workout(phone, {
            cameraAvailable: true,
            readiness: { sleep: 1, fatigue: 1, pain: 0 },
            planDay: 'mon',
        })
        expect(record.view.finished?.reason).toBe('completed')
        ok(
            await phone.app.workoutSummary.execute({
                sessionId: record.sessionId,
                painAfter: 0,
                rpe: 6,
            })
        )
        const after = await today(phone)
        expect(after.makeUp).toBeUndefined()
        expect(after.dayRings.extra).toBe(true)
        expect(after.weekRings?.consistency).toBeGreaterThan(0)
    })

    it('Thu 12-10 — after training Wednesday, nothing is left to make up', async () => {
        phone.at('2026-12-09', '19:00')
        const wednesday = await today(phone)
        expect(wednesday.makeUp).toBeUndefined() // a planned day: its own workout
        const record = await workout(phone, { cameraAvailable: true })
        ok(
            await phone.app.workoutSummary.execute({
                sessionId: record.sessionId,
                painAfter: 0,
                rpe: 6,
            })
        )
        phone.at('2026-12-10', '19:00')
        expect((await today(phone)).makeUp).toBeUndefined()
    })

    it('Sat 12-12 — Friday missed: Friday is offered', async () => {
        phone.at('2026-12-12', '10:00')
        expect((await today(phone)).makeUp?.day).toBe('fri')
    })
})
