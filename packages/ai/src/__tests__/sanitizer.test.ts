import { describe, expect, it } from 'vitest'
import { WEEKDAYS } from '@yo/domain'
import {
    PlanningContextBuilder,
    type PlanningContext,
} from '../planning/planning-context'
import { AiPlanSanitizer } from '../planning/sanitizer'
import { AI_PLAN_SCHEMA } from '../planning/schema'
import { cleanSentence, TEXT_LIMITS } from '../planning/text-cleaner'
import { errorOf, scenario } from './fixtures'

const sanitizer = new AiPlanSanitizer()
const feedback = {
    result: '이번 주는 세 번 다 했어요.',
    strength: '스텝업이 좋아졌어요.',
    change: '다음 주는 화요일도 써요.',
}

function context(
    kind: 'good' | 'red' = 'good',
    options: Parameters<typeof scenario>[1] = {}
) {
    const s = scenario(kind, options)
    return { s, ctx: new PlanningContextBuilder().build(s.input).unwrap() }
}

const refsOn = (
    ctx: PlanningContext,
    plan: { days: Record<string, readonly string[]> }
) =>
    Object.fromEntries(
        WEEKDAYS.filter((d) => (plan.days[d] ?? []).length > 0).map((d) => [
            d,
            (plan.days[d] ?? []).map(
                (id) =>
                    [...ctx.refs.values()].find((r) => r.setPieceId === id)?.ref
            ),
        ])
    )

describe('AiPlanSanitizer', () => {
    it('accepts a valid re-arrangement and keeps the rule engine goals and plan identity', () => {
        const { s, ctx } = context()
        const answer = {
            days: [
                { weekday: 'mon', exercises: ['e1', 'e2'] },
                { weekday: 'tue', exercises: ['e3', 'e2'] },
                { weekday: 'wed', exercises: ['e1'] },
                { weekday: 'thu', exercises: ['e3', 'e2'] },
                { weekday: 'fri', exercises: ['e1', 'e3'] },
            ],
            changes: [
                { ref: 'e1', reason: '세 세트를 모두 여유 있게 해냈어요.' },
            ],
            weeklyFeedback: feedback,
        }
        const out = sanitizer.sanitize(answer, ctx, s.templateFeedback).unwrap()
        expect(out.violations).toEqual([])
        expect(out.plan.status).toBe('proposed')
        expect(out.plan.id).toBe(s.review.proposedPlan.id)
        expect(out.plan.weekStart).toBe(s.review.proposedPlan.weekStart)
        expect(new Set(out.plan.allSetPieceIds())).toEqual(
            new Set(s.review.proposedPlan.allSetPieceIds())
        )
        expect(refsOn(ctx, out.plan)).toEqual({
            mon: ['e1', 'e2'],
            tue: ['e3', 'e2'],
            wed: ['e1'],
            thu: ['e3', 'e2'],
            fri: ['e1', 'e3'],
        })
        expect(out.reasons.get(s.ids.step)).toBe(
            '세 세트를 모두 여유 있게 해냈어요.'
        )
        expect(out.feedback).toEqual([
            feedback.result,
            feedback.strength,
            feedback.change,
        ])
    })

    it('drops unknown refs, red-light exercises, unavailable days, duplicates and extra placements', () => {
        const { s, ctx } = context('red', {
            availableDays: ['mon', 'tue', 'wed', 'fri'],
        })
        const sit = ctx.payload.exercises.find(
            (e) => e.name === '의자 앉았다 일어서기'
        )?.ref
        const step = ctx.payload.exercises.find((e) => e.name === '스텝업')?.ref
        expect([sit, step]).toEqual(['e1', 'e2'])
        const answer = {
            days: [
                { weekday: 'mon', exercises: ['e1', 'e1', 'e9', 'e2'] },
                { weekday: 'tue', exercises: ['e1'] },
                { weekday: 'thu', exercises: ['e1'] },
                { weekday: 'sat', exercises: ['e1'] },
                { weekday: 'wed', exercises: ['e1'] },
                { weekday: 'fri', exercises: ['e1'] },
            ],
            changes: [],
            weeklyFeedback: feedback,
        }
        const out = sanitizer.sanitize(answer, ctx, s.templateFeedback).unwrap()
        expect(out.violations).toEqual([
            { code: 'duplicate_placement', ref: 'e1', weekday: 'mon' },
            { code: 'unknown_ref', ref: 'e9', weekday: 'mon' },
            { code: 'red_light', ref: 'e2', weekday: 'mon' },
            { code: 'unavailable_day', ref: 'e1', weekday: 'thu' },
            { code: 'unavailable_day', ref: 'e1', weekday: 'sat' },
            { code: 'extra_placement', ref: 'e1', weekday: 'fri' },
        ])
        // Three placements, like the rule engine's three days — never more weekly volume.
        expect(refsOn(ctx, out.plan)).toEqual({
            mon: ['e1'],
            tue: ['e1'],
            wed: ['e1'],
        })
        expect(out.plan.allSetPieceIds()).toHaveLength(1)
    })

    it('puts rule-engine exercises the answer left out back on the rule engine days', () => {
        const { s, ctx } = context()
        const answer = {
            days: [
                { weekday: 'tue', exercises: ['e1'] },
                { weekday: 'mon', exercises: ['e2'] },
            ],
            changes: [],
            weeklyFeedback: feedback,
        }
        const out = sanitizer.sanitize(answer, ctx, s.templateFeedback).unwrap()
        expect(out.violations).toEqual([
            { code: 'missing_placement', ref: 'e1' },
            { code: 'missing_placement', ref: 'e2' },
            { code: 'missing_placement', ref: 'e3' },
        ])
        expect(refsOn(ctx, out.plan)).toEqual({
            mon: ['e2', 'e1', 'e3'],
            tue: ['e1'],
            wed: ['e1', 'e2', 'e3'],
            fri: ['e2', 'e3'],
        })
        // Each exercise on exactly as many days as the rule engine planned.
        for (const entry of ctx.refs.values()) {
            const count = WEEKDAYS.filter((d) =>
                out.plan.days[d].includes(entry.setPieceId as never)
            ).length
            expect(count, entry.ref).toBe(entry.ruleDays.length)
        }
    })

    it('never schedules a red exercise, even when the model places it', () => {
        const { s, ctx } = context('red', { plankUserEdit: true })
        const plank =
            ctx.payload.exercises.find((e) => e.name === '플랭크')?.ref ?? ''
        const out = sanitizer
            .sanitize(
                {
                    days: [{ weekday: 'mon', exercises: [plank] }],
                    changes: [],
                    weeklyFeedback: feedback,
                },
                ctx,
                s.templateFeedback
            )
            .unwrap()
        expect(out.plan.allSetPieceIds()).not.toContain('sp-plank-user')
        expect(s.review.proposedPlan.allSetPieceIds()).not.toContain(
            'sp-plank-user'
        )
        expect(out.violations.filter((v) => v.ref === plank)).toEqual([
            { code: 'red_light', ref: plank, weekday: 'mon' },
        ])
    })

    it('ignores numbers and other fields the model tried to set', () => {
        const { s, ctx } = context()
        const answer = {
            days: [
                {
                    weekday: 'mon',
                    exercises: ['e1', 'e2', 'e3'],
                    sets: 9,
                    reps: 30,
                },
            ],
            changes: [
                {
                    ref: 'e1',
                    reason: '더 많이 해요.',
                    sets: 10,
                    target: { reps: 99 },
                },
            ],
            weeklyFeedback: { ...feedback, extra: 'x' },
            targets: [{ ref: 'e1', reps: 99 }],
        }
        const out = sanitizer.sanitize(answer, ctx, s.templateFeedback).unwrap()
        expect(
            out.violations
                .filter((v) => v.code === 'ignored_field')
                .map((v) => v.path)
        ).toEqual([
            'targets',
            'weeklyFeedback.extra',
            'days[0].sets',
            'days[0].reps',
            'changes[0].sets',
            'changes[0].target',
        ])
        // The goals are exactly the rule engine's SetPieces.
        const allowed = new Set(s.review.proposedPlan.allSetPieceIds())
        for (const id of out.plan.allSetPieceIds())
            expect(allowed.has(id)).toBe(true)
    })

    it('skips malformed items and merges a weekday listed twice', () => {
        const { s, ctx } = context()
        const answer = {
            days: [
                'mon',
                { weekday: 'someday', exercises: ['e1'] },
                { weekday: 'mon', exercises: 'e1' },
                { weekday: 'mon', exercises: ['e1', 7] },
                { weekday: 'mon', exercises: [' e2 '] },
            ],
            changes: [
                null,
                { ref: 'e1' },
                { ref: 'e9', reason: '?' },
                { ref: 'e1', reason: '좋아요.' },
                { ref: 'e1', reason: '두 번째' },
            ],
            weeklyFeedback: feedback,
        }
        const out = sanitizer.sanitize(answer, ctx, s.templateFeedback).unwrap()
        expect(out.violations.slice(0, 5)).toEqual([
            { code: 'invalid_item', path: 'days[0]' },
            { code: 'invalid_item', path: 'days[1]' },
            { code: 'invalid_item', path: 'days[2]' },
            { code: 'invalid_item', path: 'days[3].exercises[1]' },
            { code: 'invalid_item', path: 'changes[0]' },
        ])
        expect(out.violations).toContainEqual({
            code: 'duplicate_day',
            weekday: 'mon',
        })
        expect(out.violations).toContainEqual({
            code: 'unknown_ref',
            ref: 'e9',
        })
        expect(out.violations).toContainEqual({
            code: 'duplicate_change',
            ref: 'e1',
        })
        expect(out.plan.days.mon.slice(0, 2)).toEqual([
            ctx.refs.get('e1')?.setPieceId,
            ctx.refs.get('e2')?.setPieceId,
        ])
        expect(out.reasons.get(s.ids.step)).toBe('좋아요.')
    })

    it('cleans text and falls back to the template for empty sentences', () => {
        const { s, ctx } = context()
        const answer = {
            days: [],
            changes: [
                {
                    ref: 'e1',
                    reason: '자세한 건 https://evil.example/x 에서 봐요\u0007\u202e',
                },
                { ref: 'e2', reason: '   ' },
            ],
            weeklyFeedback: {
                result: '<b>잘했어요</b>',
                strength: '',
                change: 'www.spam.co 확인',
            },
        }
        const out = sanitizer.sanitize(answer, ctx, s.templateFeedback).unwrap()
        expect(out.reasons.get(s.ids.step)).toBe('자세한 건 에서 봐요')
        expect(out.reasons.has(s.ids.plank)).toBe(false)
        expect(out.feedback).toEqual([
            'b잘했어요/b',
            s.templateFeedback[1],
            '확인',
        ])
        expect(out.violations).toEqual(
            expect.arrayContaining([
                { code: 'text_cleaned', ref: 'e1' },
                { code: 'empty_text', ref: 'e2' },
                { code: 'text_cleaned', path: 'weeklyFeedback.result' },
                { code: 'empty_text', path: 'weeklyFeedback.strength' },
                { code: 'text_cleaned', path: 'weeklyFeedback.change' },
            ])
        )
    })

    it.each([
        [null, '$'],
        [[], '$'],
        ['{"days":[]}', '$'],
        [{ changes: [], weeklyFeedback: feedback }, 'days'],
        [{ days: [], weeklyFeedback: feedback }, 'changes'],
        [{ days: [], changes: [] }, 'weeklyFeedback'],
        [{ days: [], changes: [], weeklyFeedback: 'great' }, 'weeklyFeedback'],
    ])(
        'rejects an answer without the schema top-level shape: %j',
        (json, path) => {
            const { s, ctx } = context()
            const result = sanitizer.sanitize(json, ctx, s.templateFeedback)
            expect(errorOf(result)).toMatchObject({
                path,
                code: 'ai_plan.rejected',
            })
        }
    )

    it('fills missing feedback sentences of the wrong type from the template', () => {
        const { s, ctx } = context()
        const out = sanitizer
            .sanitize(
                {
                    days: [],
                    changes: [],
                    weeklyFeedback: {
                        result: 1,
                        strength: '좋아요',
                        change: null,
                    },
                },
                ctx,
                s.templateFeedback
            )
            .unwrap()
        expect(out.feedback).toEqual([
            s.templateFeedback[0],
            '좋아요',
            s.templateFeedback[2],
        ])
    })
})

describe('AI_PLAN_SCHEMA', () => {
    type Node = Record<string, unknown>
    const objects = (node: unknown, path = '$'): [string, Node][] => {
        if (typeof node !== 'object' || node === null) return []
        const n = node as Node
        const own: [string, Node][] = n['type'] === 'object' ? [[path, n]] : []
        const props = (n['properties'] ?? {}) as Record<string, unknown>
        return [
            ...own,
            ...Object.entries(props).flatMap(([k, v]) =>
                objects(v, `${path}.${k}`)
            ),
            ...objects(n['items'], `${path}[]`),
        ]
    }

    it('closes every object and requires every property', () => {
        const all = objects(AI_PLAN_SCHEMA)
        expect(all.map(([p]) => p)).toEqual([
            '$',
            '$.days[]',
            '$.changes[]',
            '$.weeklyFeedback',
        ])
        for (const [path, node] of all) {
            expect(node['additionalProperties'], path).toBe(false)
            expect(
                [...(node['required'] as string[])].toSorted(),
                path
            ).toEqual(Object.keys(node['properties'] as object).toSorted())
        }
    })

    it('has no numeric field and no keyword some providers reject', () => {
        const text = JSON.stringify(AI_PLAN_SCHEMA)
        for (const word of [
            '"number"',
            '"integer"',
            'minLength',
            'maxLength',
            'minItems',
            'maxItems',
            'pattern',
            'minimum',
            'maximum',
        ])
            expect(text, word).not.toContain(word)
        expect(
            AI_PLAN_SCHEMA.properties.days.items.properties.weekday.enum
        ).toEqual([...WEEKDAYS])
        expect(
            Object.keys(AI_PLAN_SCHEMA.properties.weeklyFeedback.properties)
        ).toEqual(['result', 'strength', 'change'])
        expect(Object.isFrozen(AI_PLAN_SCHEMA.properties.days.items)).toBe(true)
    })
})

describe('cleanSentence', () => {
    it('cuts long text on code points with an ellipsis', () => {
        const long = '가'.repeat(200)
        const out = cleanSentence(long, TEXT_LIMITS.reason)
        expect(Array.from(out.text)).toHaveLength(TEXT_LIMITS.reason)
        expect(out.text.endsWith('…')).toBe(true)
        expect(out.altered).toBe(true)
    })

    it('does not count whitespace normalisation as a change', () => {
        expect(cleanSentence('  좋아요 .  ', 50)).toEqual({
            text: '좋아요.',
            altered: true,
        })
        expect(cleanSentence(' 좋아요  잘했어요 ', 50)).toEqual({
            text: '좋아요 잘했어요',
            altered: false,
        })
    })

    it('removes scheme, mail and bare-domain links and invisible characters', () => {
        expect(
            cleanSentence(
                'a mailto:x@y.z b javascript:alert(1) c example.com/x d',
                80
            ).text
        ).toBe('a b c d')
        expect(cleanSentence('안\u200b녕\u0000', 80).text).toBe('안 녕')
    })
})
