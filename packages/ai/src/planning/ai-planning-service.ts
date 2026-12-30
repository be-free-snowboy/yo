import type { ExerciseId, ValidationError, WeekPlan } from '@yo/domain'
import type { LlmClient, LlmError } from '../llm/llm-client'
import {
    PlanningContextBuilder,
    type PlanningContextInput,
} from './planning-context'
import { PLANNING_SYSTEM_PROMPT, planningUserMessage } from './prompt'
import { AI_PLAN_SCHEMA, AI_PLAN_SCHEMA_NAME } from './schema'
import {
    AiPlanSanitizer,
    type AiPlanRejected,
    type Violation,
} from './sanitizer'

export interface AiPlanningRequest extends PlanningContextInput {
    /** The rule engine's three template sentences (`WeeklyFeedbackComposer`). */
    readonly templateFeedback: readonly [string, string, string]
}

/** Why the rule engine's plan was used instead of the model's. */
export type AiFallbackReason =
    | { readonly kind: 'context_invalid'; readonly error: ValidationError }
    | { readonly kind: 'llm_failed'; readonly error: LlmError }
    | { readonly kind: 'answer_rejected'; readonly error: AiPlanRejected }
    | { readonly kind: 'unexpected' }

interface OutcomeBase {
    /** Next week's plan, status `proposed`; nothing changes until the user accepts. */
    readonly plan: WeekPlan
    readonly feedback: readonly [string, string, string]
    /** Model-written reason per exercise (empty for the rule engine's plan). */
    readonly reasons: ReadonlyMap<ExerciseId, string>
    readonly violations: readonly Violation[]
}

export type AiPlanningOutcome =
    | (OutcomeBase & { readonly source: 'ai'; readonly model: string })
    | (OutcomeBase & {
          readonly source: 'rules'
          readonly reason: AiFallbackReason
      })

export interface AiPlanningServiceOptions {
    /** Output budget per completion (default 16 000). */
    readonly maxTokens?: number
}

/**
 * Optional AI week planning (spec "AI 루틴", YO_ARCHITECTURE §8): context → model →
 * sanitizer. The rule engine's plan is always complete without AI, so any failure — no
 * key, network, refusal, an unusable answer, even a bug — falls back to it silently with
 * `source: 'rules'` and the reason. Never throws.
 */
export class AiPlanningService {
    private readonly maxTokens: number

    constructor(
        private readonly client: LlmClient,
        private readonly builder = new PlanningContextBuilder(),
        private readonly sanitizer = new AiPlanSanitizer(),
        options: AiPlanningServiceOptions = {}
    ) {
        this.maxTokens = options.maxTokens ?? 16_000
    }

    async plan(request: AiPlanningRequest): Promise<AiPlanningOutcome> {
        try {
            return await this.attempt(request)
        } catch {
            return this.rules(request, { kind: 'unexpected' })
        }
    }

    private async attempt(
        request: AiPlanningRequest
    ): Promise<AiPlanningOutcome> {
        const context = this.builder.build(request)
        if (!context.ok)
            return this.rules(request, {
                kind: 'context_invalid',
                error: context.error,
            })

        const completion = await this.client.complete({
            system: PLANNING_SYSTEM_PROMPT,
            user: planningUserMessage(context.value),
            schema: AI_PLAN_SCHEMA,
            schemaName: AI_PLAN_SCHEMA_NAME,
            maxTokens: this.maxTokens,
        })
        if (!completion.ok)
            return this.rules(request, {
                kind: 'llm_failed',
                error: completion.error,
            })

        const sanitized = this.sanitizer.sanitize(
            completion.value.json,
            context.value,
            request.templateFeedback
        )
        if (!sanitized.ok)
            return this.rules(
                request,
                { kind: 'answer_rejected', error: sanitized.error },
                sanitized.error.violations
            )
        return Object.freeze({
            source: 'ai',
            model: completion.value.model,
            plan: sanitized.value.plan,
            feedback: sanitized.value.feedback,
            reasons: sanitized.value.reasons,
            violations: sanitized.value.violations,
        })
    }

    private rules(
        request: AiPlanningRequest,
        reason: AiFallbackReason,
        violations: readonly Violation[] = []
    ): AiPlanningOutcome {
        return Object.freeze({
            source: 'rules',
            reason,
            plan: request.review.proposedPlan,
            feedback: request.templateFeedback,
            reasons: new Map<ExerciseId, string>(),
            violations: Object.freeze([...violations]),
        })
    }
}
