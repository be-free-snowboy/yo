import { describe, expect, it } from 'vitest'
import { Result } from '@yo/domain'
import {
    LlmError,
    type LlmClient,
    type LlmCompletion,
    type LlmRequest,
} from '../llm/llm-client'
import { AiPlanningService } from '../planning/ai-planning-service'
import { PlanningContextBuilder } from '../planning/planning-context'
import { PLANNING_SYSTEM_PROMPT } from '../planning/prompt'
import { AiPlanSanitizer } from '../planning/sanitizer'
import { AI_PLAN_SCHEMA, AI_PLAN_SCHEMA_NAME } from '../planning/schema'
import { scenario } from './fixtures'

class FakeLlm implements LlmClient {
    readonly provider = 'fake'
    readonly requests: LlmRequest[] = []
    constructor(
        private readonly answer: Result<LlmCompletion, LlmError> | (() => never)
    ) {}
    complete(request: LlmRequest): Promise<Result<LlmCompletion, LlmError>> {
        this.requests.push(request)
        if (typeof this.answer === 'function')
            return Promise.resolve().then(this.answer)
        return Promise.resolve(this.answer)
    }
}

const feedback = {
    result: '세 번 모두 했어요.',
    strength: '스텝업이 늘었어요.',
    change: '화요일도 해 봐요.',
}
const answer = {
    days: [
        { weekday: 'mon', exercises: ['e1', 'e2'] },
        { weekday: 'tue', exercises: ['e3', 'e2'] },
        { weekday: 'wed', exercises: ['e1', 'e3'] },
        { weekday: 'thu', exercises: ['e2'] },
        { weekday: 'fri', exercises: ['e1', 'e3'] },
    ],
    changes: [{ ref: 'e1', reason: '여유 있게 해내서 한 회씩 늘려요.' }],
    weeklyFeedback: feedback,
}

describe('AiPlanningService', () => {
    it('builds the context, asks the model with the schema and returns the sanitized plan', async () => {
        const s = scenario('good')
        const llm = new FakeLlm(
            Result.ok({ json: answer, model: 'claude-opus-5-5' })
        )
        const out = await new AiPlanningService(llm).plan({
            ...s.input,
            templateFeedback: s.templateFeedback,
        })
        expect(out.source).toBe('ai')
        if (out.source !== 'ai') return
        expect(out.model).toBe('claude-opus-5-5')
        expect(out.violations).toEqual([])
        expect(out.feedback).toEqual([
            feedback.result,
            feedback.strength,
            feedback.change,
        ])
        expect(out.reasons.get(s.ids.step)).toBe(
            '여유 있게 해내서 한 회씩 늘려요.'
        )
        expect(out.plan.status).toBe('proposed')
        expect(out.plan.plannedDays()).toEqual([
            'mon',
            'tue',
            'wed',
            'thu',
            'fri',
        ])
        expect(new Set(out.plan.allSetPieceIds())).toEqual(
            new Set(s.review.proposedPlan.allSetPieceIds())
        )
        const [request] = llm.requests
        expect(request).toMatchObject({
            system: PLANNING_SYSTEM_PROMPT,
            schema: AI_PLAN_SCHEMA,
            schemaName: AI_PLAN_SCHEMA_NAME,
            maxTokens: 16_000,
        })
        expect(request?.user).toContain('"ref":"e1"')
        expect(request?.user).not.toContain('Asia/Seoul')
    })

    it('reports violations while still using a usable answer', async () => {
        const s = scenario('red')
        const llm = new FakeLlm(
            Result.ok({
                json: {
                    ...answer,
                    days: [{ weekday: 'sat', exercises: ['e1', 'e2'] }],
                },
                model: 'm',
            })
        )
        const out = await new AiPlanningService(llm).plan({
            ...s.input,
            templateFeedback: s.templateFeedback,
        })
        expect(out.source).toBe('ai')
        expect(out.violations.map((v) => v.code)).toEqual(
            expect.arrayContaining([
                'red_light',
                'unavailable_day',
                'missing_placement',
            ])
        )
        expect(out.plan.allSetPieceIds()).toEqual(
            s.review.proposedPlan.allSetPieceIds()
        )
    })

    it.each([
        'auth',
        'rate_limited',
        'refused',
        'invalid_response',
        'network',
        'timeout',
        'unavailable',
    ] as const)(
        'falls back to the rule engine when the provider fails with %s',
        async (kind) => {
            const s = scenario('good')
            const error = new LlmError(kind, { provider: 'fake' })
            const out = await new AiPlanningService(
                new FakeLlm(Result.err(error))
            ).plan({
                ...s.input,
                templateFeedback: s.templateFeedback,
            })
            expect(out).toMatchObject({
                source: 'rules',
                reason: { kind: 'llm_failed', error },
            })
            expect(out.plan).toBe(s.review.proposedPlan)
            expect(out.feedback).toBe(s.templateFeedback)
            expect(out.reasons.size).toBe(0)
        }
    )

    it('falls back when the answer is unusable, keeping the violations found', async () => {
        const s = scenario('good')
        const llm = new FakeLlm(
            Result.ok({ json: { days: 'all week', extra: 1 }, model: 'm' })
        )
        const out = await new AiPlanningService(llm).plan({
            ...s.input,
            templateFeedback: s.templateFeedback,
        })
        expect(out).toMatchObject({
            source: 'rules',
            reason: { kind: 'answer_rejected' },
            violations: [{ code: 'ignored_field', path: 'extra' }],
        })
        expect(out.plan).toBe(s.review.proposedPlan)
    })

    it('falls back without calling the model when the context cannot be built', async () => {
        const s = scenario('good')
        const llm = new FakeLlm(Result.ok({ json: answer, model: 'm' }))
        const out = await new AiPlanningService(llm).plan({
            ...s.input,
            histories: new Map(),
            templateFeedback: s.templateFeedback,
        })
        expect(out).toMatchObject({
            source: 'rules',
            reason: { kind: 'context_invalid' },
        })
        expect(llm.requests).toHaveLength(0)
    })

    it('never throws, even when a collaborator does', async () => {
        const s = scenario('good')
        const throwing = new FakeLlm(() => {
            throw new Error('bug')
        })
        const out = await new AiPlanningService(throwing).plan({
            ...s.input,
            templateFeedback: s.templateFeedback,
        })
        expect(out).toMatchObject({
            source: 'rules',
            reason: { kind: 'unexpected' },
        })
        const brokenBuilder = {
            build: () => {
                throw new Error('bug')
            },
        } as unknown as PlanningContextBuilder
        const out2 = await new AiPlanningService(
            new FakeLlm(Result.ok({ json: answer, model: 'm' })),
            brokenBuilder
        ).plan({
            ...s.input,
            templateFeedback: s.templateFeedback,
        })
        expect(out2.source).toBe('rules')
    })

    it('passes a custom output budget', async () => {
        const s = scenario('good')
        const llm = new FakeLlm(Result.ok({ json: answer, model: 'm' }))
        await new AiPlanningService(
            llm,
            new PlanningContextBuilder(),
            new AiPlanSanitizer(),
            { maxTokens: 4000 }
        ).plan({
            ...s.input,
            templateFeedback: s.templateFeedback,
        })
        expect(llm.requests[0]?.maxTokens).toBe(4000)
    })
})
