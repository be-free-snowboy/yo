import {
    DomainError,
    Result,
    WEEKDAYS,
    WeekPlan,
    emptyWeekDays,
    type ExerciseId,
    type SetPieceId,
    type Weekday,
} from '@yo/domain'
import { Json } from '../llm/json-text'
import type { PlanningContext, RefEntry } from './planning-context'
import type {
    AiPlan,
    AiPlanChange,
    AiPlanDay,
    AiWeeklyFeedback,
} from './schema'
import { TEXT_LIMITS, cleanSentence } from './text-cleaner'

export type ViolationCode =
    /** A ref that is not in the context. */
    | 'unknown_ref'
    /** A paused (red pain light) exercise was scheduled, or left out of the AI plan. */
    | 'red_light'
    /** A day outside the user's available days. */
    | 'unavailable_day'
    /** The same exercise twice on one day. */
    | 'duplicate_placement'
    /** An exercise on more days than the rule engine planned (would raise weekly volume). */
    | 'extra_placement'
    /** The rule engine planned more days than the answer gave; filled from its layout. */
    | 'missing_placement'
    /** The same weekday listed twice; merged. */
    | 'duplicate_day'
    /** A second reason for the same exercise; the first one is kept. */
    | 'duplicate_change'
    /** A field outside the schema (e.g. a number the model tried to set); ignored. */
    | 'ignored_field'
    /** An item with the wrong shape; skipped. */
    | 'invalid_item'
    /** A sentence had control characters, URLs or markup removed, or was shortened. */
    | 'text_cleaned'
    /** A sentence was empty after cleaning; the rule engine's text is used. */
    | 'empty_text'

export interface Violation {
    readonly code: ViolationCode
    readonly ref?: string
    readonly weekday?: Weekday
    /** Field path for shape problems, e.g. `days[2].sets`. */
    readonly path?: string
}

/** The model's answer reduced to what the rule engine allows. */
export interface SanitizedPlan {
    /** Status `proposed`, the rule engine's goals (SetPiece ids) only. */
    readonly plan: WeekPlan
    /** Model-written reason per exercise that has one. */
    readonly reasons: ReadonlyMap<ExerciseId, string>
    /** Result, strength, change. */
    readonly feedback: readonly [string, string, string]
    readonly violations: readonly Violation[]
}

/** The answer does not have the schema's top-level shape; nothing of it is used. */
export class AiPlanRejected extends DomainError {
    constructor(
        readonly path: string,
        readonly violations: readonly Violation[] = []
    ) {
        super('ai_plan.rejected', `The AI answer is unusable at ${path}`, {
            path,
        })
    }
}

const TOP_KEYS = ['days', 'changes', 'weeklyFeedback'] as const
const FEEDBACK_KEYS = ['result', 'strength', 'change'] as const

/**
 * Applies the rule engine's authority to a model answer (YO_ARCHITECTURE §8, P3):
 * unknown refs, red-light exercises, days outside availability, duplicate and extra
 * placements are dropped; rule-engine exercises the answer left out (or under-placed)
 * are put back on the rule engine's days; any extra field — including any number — is
 * ignored, because targets always come from the rule engine's SetPieces; text is cleaned
 * and bounded. Every correction is reported as a violation.
 */
export class AiPlanSanitizer {
    sanitize(
        json: unknown,
        context: PlanningContext,
        templateFeedback: readonly [string, string, string]
    ): Result<SanitizedPlan, AiPlanRejected> {
        const violations: Violation[] = []
        const parsed = this.parse(json, violations)
        if (!parsed.ok)
            return Result.err(new AiPlanRejected(parsed.error, violations))
        const answer = parsed.value

        const days = this.place(answer.days, context, violations)
        const plan = WeekPlan.create({
            id: context.rulePlan.id,
            weekStart: context.rulePlan.weekStart,
            days,
            status: 'proposed',
            rationale:
                'AI가 요일 배치를 제안했어요. 목표치는 규칙 엔진이 정했어요.',
        })
        /* v8 ignore next -- placement never repeats an id on a day */
        if (!plan.ok) return Result.err(new AiPlanRejected('days', violations))

        return Result.ok(
            Object.freeze({
                plan: plan.value,
                reasons: this.reasons(answer.changes, context, violations),
                feedback: this.feedback(
                    answer.weeklyFeedback,
                    templateFeedback,
                    violations
                ),
                violations: Object.freeze(violations),
            })
        )
    }

    // ── parsing ─────────────────────────────────────────────────────────────────────

    private parse(
        json: unknown,
        violations: Violation[]
    ): Result<AiPlan, string> {
        if (!Json.isObject(json)) return Result.err('$')
        this.extraKeys(json, TOP_KEYS, '', violations)
        if (!Array.isArray(json['days'])) return Result.err('days')
        if (!Array.isArray(json['changes'])) return Result.err('changes')
        const feedback = json['weeklyFeedback']
        if (!Json.isObject(feedback)) return Result.err('weeklyFeedback')
        this.extraKeys(feedback, FEEDBACK_KEYS, 'weeklyFeedback.', violations)

        const days: AiPlanDay[] = []
        json['days'].forEach((item: unknown, i) => {
            const path = `days[${i}]`
            if (!Json.isObject(item))
                return void violations.push({ code: 'invalid_item', path })
            this.extraKeys(
                item,
                ['weekday', 'exercises'],
                `${path}.`,
                violations
            )
            const weekday = item['weekday']
            const exercises = item['exercises']
            if (
                typeof weekday !== 'string' ||
                !(WEEKDAYS as readonly string[]).includes(weekday) ||
                !Array.isArray(exercises)
            )
                return void violations.push({ code: 'invalid_item', path })
            const refs: string[] = []
            exercises.forEach((ref: unknown, j) => {
                if (typeof ref === 'string') refs.push(ref.trim())
                else
                    violations.push({
                        code: 'invalid_item',
                        path: `${path}.exercises[${j}]`,
                    })
            })
            days.push({ weekday: weekday as Weekday, exercises: refs })
        })

        const changes: AiPlanChange[] = []
        json['changes'].forEach((item: unknown, i) => {
            const path = `changes[${i}]`
            if (!Json.isObject(item))
                return void violations.push({ code: 'invalid_item', path })
            this.extraKeys(item, ['ref', 'reason'], `${path}.`, violations)
            const ref = item['ref']
            const reason = item['reason']
            if (typeof ref !== 'string' || typeof reason !== 'string')
                return void violations.push({ code: 'invalid_item', path })
            changes.push({ ref: ref.trim(), reason })
        })

        const sentence = (key: (typeof FEEDBACK_KEYS)[number]) => {
            const value = feedback[key]
            return typeof value === 'string' ? value : ''
        }
        return Result.ok({
            days,
            changes,
            weeklyFeedback: {
                result: sentence('result'),
                strength: sentence('strength'),
                change: sentence('change'),
            },
        })
    }

    private extraKeys(
        object: Record<string, unknown>,
        allowed: readonly string[],
        prefix: string,
        violations: Violation[]
    ): void {
        for (const key of Object.keys(object))
            if (!allowed.includes(key))
                violations.push({
                    code: 'ignored_field',
                    path: `${prefix}${key}`,
                })
    }

    // ── placement ───────────────────────────────────────────────────────────────────

    private place(
        answerDays: readonly AiPlanDay[],
        context: PlanningContext,
        violations: Violation[]
    ): Record<Weekday, SetPieceId[]> {
        const days = emptyWeekDays()
        const placedOn = new Map<string, Set<Weekday>>()
        const seenDays = new Set<Weekday>()

        for (const day of answerDays) {
            if (seenDays.has(day.weekday))
                violations.push({ code: 'duplicate_day', weekday: day.weekday })
            seenDays.add(day.weekday)
            const available = context.availableDays.includes(day.weekday)
            for (const ref of day.exercises) {
                const entry = context.refs.get(ref)
                if (!entry) {
                    violations.push({
                        code: 'unknown_ref',
                        ref,
                        weekday: day.weekday,
                    })
                    continue
                }
                if (!entry.schedulable || !entry.setPieceId) {
                    violations.push({
                        code: 'red_light',
                        ref,
                        weekday: day.weekday,
                    })
                    continue
                }
                if (!available) {
                    violations.push({
                        code: 'unavailable_day',
                        ref,
                        weekday: day.weekday,
                    })
                    continue
                }
                const on = placedOn.get(ref) ?? new Set<Weekday>()
                if (on.has(day.weekday)) {
                    violations.push({
                        code: 'duplicate_placement',
                        ref,
                        weekday: day.weekday,
                    })
                    continue
                }
                if (on.size >= entry.ruleDays.length) {
                    violations.push({
                        code: 'extra_placement',
                        ref,
                        weekday: day.weekday,
                    })
                    continue
                }
                on.add(day.weekday)
                placedOn.set(ref, on)
                days[day.weekday].push(entry.setPieceId)
            }
        }

        for (const entry of context.refs.values())
            this.fillMissing(
                entry,
                days,
                placedOn,
                context.availableDays,
                violations
            )
        return days
    }

    /**
     * Puts an under-placed rule-engine exercise back on the rule engine's own days, but
     * only on days the user can train: a rule day that is no longer available (the user
     * changed their days since the layout was made) is replaced by another available day,
     * never kept (trial #3, N3). With too few available days the exercise stays
     * under-placed, which only lowers the week's volume.
     */
    private fillMissing(
        entry: RefEntry,
        days: Record<Weekday, SetPieceId[]>,
        placedOn: Map<string, Set<Weekday>>,
        availableDays: readonly Weekday[],
        violations: Violation[]
    ): void {
        if (!entry.setPieceId) return
        if (!entry.schedulable) {
            // The rule engine kept a red-light exercise (e.g. a user-edited goal): P3
            // wins, the AI plan leaves it out, and the user sees why.
            violations.push({ code: 'red_light', ref: entry.ref })
            return
        }
        const on = placedOn.get(entry.ref) ?? new Set<Weekday>()
        if (on.size >= entry.ruleDays.length) return
        violations.push({ code: 'missing_placement', ref: entry.ref })
        for (const day of entry.ruleDays)
            if (!availableDays.includes(day))
                violations.push({
                    code: 'unavailable_day',
                    ref: entry.ref,
                    weekday: day,
                })
        const candidates = [
            ...entry.ruleDays.filter((d) => availableDays.includes(d)),
            ...WEEKDAYS.filter(
                (d) => availableDays.includes(d) && !entry.ruleDays.includes(d)
            ),
        ]
        for (const day of candidates) {
            if (on.size >= entry.ruleDays.length) break
            if (on.has(day)) continue
            on.add(day)
            days[day].push(entry.setPieceId)
        }
        placedOn.set(entry.ref, on)
    }

    // ── words ───────────────────────────────────────────────────────────────────────

    private reasons(
        changes: readonly AiPlanChange[],
        context: PlanningContext,
        violations: Violation[]
    ): ReadonlyMap<ExerciseId, string> {
        const out = new Map<ExerciseId, string>()
        for (const change of changes) {
            const entry = context.refs.get(change.ref)
            if (!entry) {
                violations.push({ code: 'unknown_ref', ref: change.ref })
                continue
            }
            if (out.has(entry.exerciseId)) {
                violations.push({ code: 'duplicate_change', ref: change.ref })
                continue
            }
            const cleaned = cleanSentence(change.reason, TEXT_LIMITS.reason)
            if (cleaned.text.length === 0) {
                violations.push({ code: 'empty_text', ref: change.ref })
                continue
            }
            if (cleaned.altered)
                violations.push({ code: 'text_cleaned', ref: change.ref })
            out.set(entry.exerciseId, cleaned.text)
        }
        return out
    }

    private feedback(
        answer: AiWeeklyFeedback,
        template: readonly [string, string, string],
        violations: Violation[]
    ): readonly [string, string, string] {
        const one = (key: (typeof FEEDBACK_KEYS)[number], fallback: string) => {
            const path = `weeklyFeedback.${key}`
            const cleaned = cleanSentence(
                answer[key],
                TEXT_LIMITS.feedbackSentence
            )
            if (cleaned.text.length === 0) {
                violations.push({ code: 'empty_text', path })
                return fallback
            }
            if (cleaned.altered) violations.push({ code: 'text_cleaned', path })
            return cleaned.text
        }
        return Object.freeze([
            one('result', template[0]),
            one('strength', template[1]),
            one('change', template[2]),
        ] as const)
    }
}
