import { describe, expect, it } from 'vitest'
import { WEEKDAYS } from '@yo/domain'
import { PlanningContextBuilder } from '../planning/planning-context'
import { AiPlanSanitizer } from '../planning/sanitizer'
import { scenario } from './fixtures'

const feedback = {
    result: '잘했어요.',
    strength: '꾸준했어요.',
    change: '그대로 해요.',
}

describe('trial #3, N3 — the sanitizer never schedules a day the user cannot train', () => {
    it('refills left-out exercises on available days only, even when the rule layout uses old days', () => {
        // The rule engine copied last week's Mon/Wed/Fri layout; the user now trains Tue/Thu/Sat.
        const s = scenario('good', { availableDays: ['tue', 'thu', 'sat'] })
        const ctx = new PlanningContextBuilder().build(s.input).unwrap()
        const out = new AiPlanSanitizer()
            .sanitize(
                {
                    days: [{ weekday: 'tue', exercises: ['e1'] }],
                    changes: [],
                    weeklyFeedback: feedback,
                },
                ctx,
                s.templateFeedback
            )
            .unwrap()
        const used = WEEKDAYS.filter((d) => out.plan.days[d].length > 0)
        expect(used.every((d) => ctx.availableDays.includes(d))).toBe(true)
        // Volume never exceeds the rule engine's: each exercise on at most its rule day count.
        for (const entry of ctx.refs.values()) {
            const placed = WEEKDAYS.filter((d) =>
                out.plan.days[d].includes(entry.setPieceId!)
            ).length
            expect(placed, entry.ref).toBeLessThanOrEqual(entry.ruleDays.length)
            expect(placed, entry.ref).toBe(
                Math.min(entry.ruleDays.length, ctx.availableDays.length)
            )
        }
        expect(out.violations).toContainEqual({
            code: 'unavailable_day',
            ref: 'e2',
            weekday: 'mon',
        })
    })

    it('leaves an exercise under-placed rather than use an unavailable day', () => {
        const s = scenario('good', { availableDays: ['sun'] })
        const ctx = new PlanningContextBuilder().build(s.input).unwrap()
        const out = new AiPlanSanitizer()
            .sanitize(
                { days: [], changes: [], weeklyFeedback: feedback },
                ctx,
                s.templateFeedback
            )
            .unwrap()
        expect(WEEKDAYS.filter((d) => out.plan.days[d].length > 0)).toEqual([
            'sun',
        ])
    })
})
