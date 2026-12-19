import { WEEKDAYS, type Weekday } from '@yo/domain'
import { deepFreeze } from './freeze'

export const AI_PLAN_SCHEMA_NAME = 'yo_week_plan'

/**
 * What the model may answer (YO_ARCHITECTURE §8). Only placement and words — there is
 * no numeric field, so a model cannot even express a target. Every object is closed and
 * lists every property as required, and the schema uses only keywords every provider's
 * structured-output mode accepts (no length, count or pattern constraints: those are
 * enforced by `AiPlanSanitizer`).
 */
export const AI_PLAN_SCHEMA = deepFreeze({
    type: 'object',
    additionalProperties: false,
    required: ['days', 'changes', 'weeklyFeedback'],
    properties: {
        days: {
            type: 'array',
            description:
                'Training days of next week. Each exercise ref appears on as many days as its ruleDays.',
            items: {
                type: 'object',
                additionalProperties: false,
                required: ['weekday', 'exercises'],
                properties: {
                    weekday: { type: 'string', enum: [...WEEKDAYS] },
                    exercises: {
                        type: 'array',
                        description:
                            'Exercise refs such as "e1", in training order.',
                        items: { type: 'string' },
                    },
                },
            },
        },
        changes: {
            type: 'array',
            description: 'One short Korean sentence per changed exercise.',
            items: {
                type: 'object',
                additionalProperties: false,
                required: ['ref', 'reason'],
                properties: {
                    ref: { type: 'string' },
                    reason: { type: 'string' },
                },
            },
        },
        weeklyFeedback: {
            type: 'object',
            description: 'Exactly three Korean sentences.',
            additionalProperties: false,
            required: ['result', 'strength', 'change'],
            properties: {
                result: { type: 'string', description: "This week's result." },
                strength: {
                    type: 'string',
                    description: 'One thing done well.',
                },
                change: {
                    type: 'string',
                    description: 'One change for next week.',
                },
            },
        },
    },
} as const)

export interface AiPlanDay {
    readonly weekday: Weekday
    /** Context refs (`"e1"`), never stored ids. */
    readonly exercises: readonly string[]
}

export interface AiPlanChange {
    readonly ref: string
    readonly reason: string
}

/** The three weekly feedback sentences: result, one strength, one change (spec "피드백"). */
export interface AiWeeklyFeedback {
    readonly result: string
    readonly strength: string
    readonly change: string
}

/** A model answer that conforms to `AI_PLAN_SCHEMA`. */
export interface AiPlan {
    readonly days: readonly AiPlanDay[]
    readonly changes: readonly AiPlanChange[]
    readonly weeklyFeedback: AiWeeklyFeedback
}
