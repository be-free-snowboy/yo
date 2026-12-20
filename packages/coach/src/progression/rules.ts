import {
    Targets,
    type BodyArea,
    type Equipment,
    type Exercise,
    type ExerciseId,
    type SetPiece,
    type Target,
} from '@yo/domain'
import { josa } from '../voice/josa'
import type { ExerciseWeek, WeekMetrics } from './exercise-week'
import type { GoalTrend } from './goal-trend'
import type { ProgressionPolicy } from './policy'

export type ProgressionAction =
    | 'increase'
    | 'addSet'
    | 'switchHarder'
    | 'hold'
    | 'decrease'
    | 'deload'
    | 'restore'
    | 'remove'
    | 'switchEasier'
    | 'resume'
    /** A newly registered exercise joins next week's plan. */
    | 'add'

/** New goal values for the same exercise, or for the variant named by `switchTo`. */
export interface GoalChange {
    readonly sets?: number
    readonly target?: Target
}

/** The outcome of the rule chain for one exercise. Explainable by construction (inv. 2). */
export interface ProgressionDecision {
    readonly exerciseId: ExerciseId
    readonly ruleId: string
    readonly action: ProgressionAction
    readonly change?: GoalChange
    readonly switchTo?: ExerciseId
    /** One short sentence shown in the "무엇이 왜 바뀌었는지" screen. */
    readonly reason: string
    /** Progression is stopped for this exercise (P3). */
    readonly stopped?: boolean
    /** The sore area that took it out or made it lighter (rule `sore-area`). */
    readonly area?: BodyArea
}

export interface RuleContext {
    readonly week: ExerciseWeek
    readonly previous: ExerciseWeek | undefined
    readonly metrics: WeekMetrics
    readonly previousMetrics: WeekMetrics | undefined
    readonly trend: GoalTrend
    /** Plan-level share of planned days actually trained. */
    readonly adherence: number
    /** The same for the week before, when known. */
    readonly previousAdherence?: number
    readonly policy: ProgressionPolicy
    /** The user's own exercises by id (variants must exist to be proposed). */
    readonly exerciseById: (id: ExerciseId) => Exercise | undefined
    /** Whole weeks since the user last trained, when known (trial #4, I1). */
    readonly weeksAway?: number
    /**
     * Whether the sessions under review ever logged this exercise. A goal that was
     * never trained has no fitness to lose over a break.
     */
    readonly trainedBefore?: boolean
    /**
     * The user's current conditions from 설정 (trial #5, P6). An exercise that loads a
     * sore area, or needs equipment the user no longer has, leaves next week.
     */
    readonly soreAreas?: readonly BodyArea[]
    readonly equipment?: readonly Equipment[]
}

/** One row of the spec's weekly rule table (Chain of Responsibility). */
export interface ProgressionRule {
    readonly id: string
    decide(ctx: RuleContext): ProgressionDecision | undefined
}

const decision = (
    ctx: RuleContext,
    ruleId: string,
    action: ProgressionAction,
    reason: string,
    extra: Partial<ProgressionDecision> = {}
): ProgressionDecision =>
    Object.freeze({
        exerciseId: ctx.week.exercise.id,
        ruleId,
        action,
        reason,
        ...extra,
    })

/** Korean names of the body areas, for reasons and feedback. */
export const BODY_AREA_NAMES: Readonly<Record<BodyArea, string>> =
    Object.freeze({
        knee: '무릎',
        hip: '고관절',
        lowerBack: '허리',
        shoulder: '어깨',
        wrist: '손목',
        ankle: '발목',
        neck: '목',
    })

/** "3세트 모두", but "1세트" alone (trial #2, m2). */
const setsPhrase = (sets: number) => (sets > 1 ? `${sets}세트 모두` : '1세트를')

/** Pain red: drop the exercise or swap to the easier variant; progression stops. */
export const PainRedRule: ProgressionRule = {
    id: 'pain-red',
    decide(ctx) {
        if (ctx.metrics.light !== 'red') return undefined
        const easierId = ctx.week.exercise.progression.easierVariantId
        const easier = easierId ? ctx.exerciseById(easierId) : undefined
        if (easier) {
            return decision(
                ctx,
                this.id,
                'switchEasier',
                `통증이 있어서 다음 주는 ${josa(easier.name, '으로/로')} 가볍게 해요.`,
                {
                    switchTo: easier.id,
                    stopped: true,
                }
            )
        }
        return decision(
            ctx,
            this.id,
            'remove',
            '통증이 있어서 다음 주는 쉬어요.',
            { stopped: true }
        )
    },
}

/** Not done at all this week: same goal again, never a cut for a skipped week. */
export const NotPerformedRule: ProgressionRule = {
    id: 'not-performed',
    decide(ctx) {
        if (ctx.metrics.performedSets > 0) return undefined
        return decision(
            ctx,
            this.id,
            'hold',
            '이번 주엔 못 했어요. 같은 목표로 다시 해요.'
        )
    },
}

/** Only lighter doses this week (minimum sessions, tired days): no evidence either way. */
export const AdjustedWeekRule: ProgressionRule = {
    id: 'adjusted-week',
    decide(ctx) {
        if (ctx.metrics.expectedSets > 0) return undefined
        return decision(
            ctx,
            this.id,
            'hold',
            '가볍게 한 주였어요. 같은 목표로 다시 해요.'
        )
    },
}

/** Plan adherence below 60 %: fix the schedule before raising anything. */
export const ConsistencyGateRule: ProgressionRule = {
    id: 'consistency-gate',
    decide(ctx) {
        if (ctx.adherence >= ctx.policy.consistencyMin) return undefined
        return decision(
            ctx,
            this.id,
            'hold',
            '운동한 날이 적어서 목표는 그대로 두고 일정을 먼저 맞춰요.'
        )
    },
}

/**
 * After a recovery week, go back to the goal before it, but only when the body agrees:
 * no pain signal and not exhausted (trial #2, M5). Otherwise one more recovery week.
 */
export const DeloadReturnRule: ProgressionRule = {
    id: 'deload-return',
    decide(ctx) {
        const before = ctx.trend.deloadedFrom(
            ctx.week.weekStart,
            ctx.policy.increaseWeeksBeforeDeload
        )
        if (!before) return undefined
        const { light, rpe, completion } = ctx.metrics
        const ready =
            light !== 'yellow' &&
            light !== 'red' &&
            rpe < ctx.policy.hardRpe &&
            completion >= ctx.policy.holdBelow
        if (!ready)
            return decision(ctx, this.id, 'hold', '회복 주간을 한 주 더 해요.')
        return decision(
            ctx,
            this.id,
            'restore',
            '회복 주간을 마쳤어요. 이전 목표로 돌아가요.',
            {
                change: { sets: before.sets, target: before.target },
            }
        )
    },
}

/**
 * A sore area the user marked in 설정 after onboarding (trial #5, P6): an exercise that
 * loads it switches to its easier variant when that one spares the area, and otherwise
 * leaves next week. Red pain comes first; this is a plan condition, not a pain signal, so
 * progression is not "stopped" and nothing here says 통증.
 */
export const SoreAreaRule: ProgressionRule = {
    id: 'sore-area',
    decide(ctx) {
        const sore = ctx.soreAreas ?? []
        const area = ctx.week.exercise.loads.find((a) => sore.includes(a))
        if (!area) return undefined
        const name = BODY_AREA_NAMES[area]
        const easierId = ctx.week.exercise.progression.easierVariantId
        const easier = easierId ? ctx.exerciseById(easierId) : undefined
        if (easier && !easier.isContraindicatedFor(sore))
            return decision(
                ctx,
                this.id,
                'switchEasier',
                `${name}에 부담이 적은 ${josa(easier.name, '으로/로')} 바꿔서 해요.`,
                { switchTo: easier.id, area }
            )
        return decision(
            ctx,
            this.id,
            'remove',
            `${name}에 부담이 커서 다음 주 계획에서 빼요.`,
            { area }
        )
    },
}

/**
 * Equipment the user no longer has (설정, trial #5, P6): the exercise switches to its
 * easier variant when that one can be done, otherwise it leaves next week.
 */
export const EquipmentRule: ProgressionRule = {
    id: 'equipment',
    decide(ctx) {
        if (ctx.equipment === undefined) return undefined
        const have = ctx.equipment
        if (ctx.week.exercise.isDoableWith(have)) return undefined
        const easierId = ctx.week.exercise.progression.easierVariantId
        const easier = easierId ? ctx.exerciseById(easierId) : undefined
        if (
            easier &&
            easier.isDoableWith(have) &&
            !easier.isContraindicatedFor(ctx.soreAreas ?? [])
        )
            return decision(
                ctx,
                this.id,
                'switchEasier',
                `지금 있는 도구로 할 수 있는 ${josa(easier.name, '으로/로')} 바꿔서 해요.`,
                { switchTo: easier.id }
            )
        return decision(
            ctx,
            this.id,
            'remove',
            '필요한 도구가 없어서 다음 주 계획에서 빼요.'
        )
    },
}

/**
 * The recovery dose of a goal: fewer sets when that lands within ±5 % of the kept share
 * (e.g. 3 → 2 sets); otherwise a smaller amount, so a 2-set goal is not halved
 * (trial #2, m5).
 */
function recoveryChange(goal: SetPiece, keep: number): GoalChange {
    const { sets } = goal
    const fewerSets = Math.round(sets * keep)
    return fewerSets >= 1 && Math.abs(fewerSets / sets - keep) <= 0.05
        ? { sets: fewerSets }
        : {
              target: Targets.withAmount(
                  goal.target,
                  Math.max(1, Math.round(goal.amount * keep))
              ),
          }
}

/**
 * Back after a long break (trial #4, I1): weeks without any training lose fitness, so
 * the first week back is a recovery week, whatever this week's log says. The usual
 * rules then build back up from there. Pain still comes first.
 */
export const LongBreakRule: ProgressionRule = {
    id: 'long-break',
    decide(ctx) {
        if ((ctx.weeksAway ?? 0) < ctx.policy.longBreakWeeks) return undefined
        if (ctx.trainedBefore === false) return undefined
        return decision(
            ctx,
            this.id,
            'deload',
            '오래 쉬었어요. 가볍게 다시 시작해요.',
            { change: recoveryChange(ctx.week.goal, ctx.policy.deloadKeep) }
        )
    },
}

/** Three increase weeks in a row: a recovery week at 60–70 % of the volume. */
export const DeloadRule: ProgressionRule = {
    id: 'deload',
    decide(ctx) {
        if (
            ctx.trend.increaseStreak(ctx.week.weekStart) <
            ctx.policy.increaseWeeksBeforeDeload
        )
            return undefined
        return decision(ctx, this.id, 'deload', '회복 주간이에요.', {
            change: recoveryChange(ctx.week.goal, ctx.policy.deloadKeep),
        })
    },
}

/**
 * Under 80 % on the days it was trained, two weeks running on the same goal: −10 %.
 * The week before must also have been trained at full dose and not cut short by a
 * schedule problem (trial #2, M3).
 */
export const UnderperformRule: ProgressionRule = {
    id: 'underperform',
    decide(ctx) {
        const { holdBelow, underperformCut, consistencyMin } = ctx.policy
        const prev = ctx.previousMetrics
        if (
            ctx.metrics.completion >= holdBelow ||
            !prev ||
            prev.expectedSets === 0 ||
            prev.completion >= holdBelow
        )
            return undefined
        if (
            ctx.previousAdherence !== undefined &&
            ctx.previousAdherence < consistencyMin
        )
            return undefined
        if (!ctx.previous || !ctx.previous.goal.sameGoalAs(ctx.week.goal))
            return undefined
        const amount = ctx.week.goal.amount
        const next = Math.max(
            1,
            Math.min(amount - 1, Math.round(amount * (1 - underperformCut)))
        )
        if (next >= amount)
            return decision(
                ctx,
                this.id,
                'hold',
                '목표가 높았지만 더 낮출 수 없어요. 그대로 해요.'
            )
        return decision(ctx, this.id, 'decrease', '목표가 너무 높았어요.', {
            change: { target: Targets.withAmount(ctx.week.goal.target, next) },
        })
    },
}

/** 80–99 %, RPE 9+, or yellow light: keep the goal. */
export const HoldRule: ProgressionRule = {
    id: 'hold',
    decide(ctx) {
        const { completion, rpe, light } = ctx.metrics
        if (light === 'yellow')
            return decision(
                ctx,
                this.id,
                'hold',
                '통증이 조금 남아서 목표를 그대로 둬요.'
            )
        if (rpe >= ctx.policy.hardRpe)
            return decision(
                ctx,
                this.id,
                'hold',
                '많이 힘들었던 주라 목표를 그대로 둬요.'
            )
        if (completion >= ctx.policy.holdBelow && completion < 1)
            return decision(ctx, this.id, 'hold', '아직 몸이 적응 중이에요.')
        return undefined
    },
}

/**
 * At the rep (or time) cap: add a set, then switch to the harder variant at the floor.
 * Aerobic work grows at most 10 % a week, so an added set lowers the amount to keep the
 * weekly volume within the cap (trial #2, M6).
 */
export const RepCapRule: ProgressionRule = {
    id: 'rep-cap',
    decide(ctx) {
        const { goal, exercise } = ctx.week
        const limits = exercise.progression
        const cap =
            goal.target.type === 'reps' ? limits.repCap : limits.timeCapSec
        if (
            !ctx.metrics.allMet ||
            ctx.metrics.rpe > ctx.policy.easyRpe ||
            goal.amount < cap
        )
            return undefined
        const unit = goal.target.type === 'reps' ? '횟수' : '시간'
        if (goal.sets < limits.maxSets) {
            if (exercise.modality === 'aerobic') {
                const sets = goal.sets + 1
                const amount = Math.floor(
                    ((1 + ctx.policy.aerobicWeeklyCap) *
                        goal.sets *
                        goal.amount) /
                        sets
                )
                return decision(
                    ctx,
                    this.id,
                    'addSet',
                    `${unit} 상한에 닿았어요. 세트를 늘리고 한 세트는 조금 줄여요.`,
                    {
                        change: {
                            sets,
                            target: Targets.withAmount(
                                goal.target,
                                Math.max(1, amount)
                            ),
                        },
                    }
                )
            }
            return decision(
                ctx,
                this.id,
                'addSet',
                `${unit} 상한에 닿았어요. 세트를 늘려요.`,
                { change: { sets: goal.sets + 1 } }
            )
        }
        const harderId = limits.harderVariantId
        const harder = harderId ? ctx.exerciseById(harderId) : undefined
        if (harder) {
            const target: Target = harder.isMotionCapable()
                ? { type: 'reps', reps: harder.progression.repFloor }
                : {
                      type: 'time',
                      seconds: Math.min(
                          goal.target.type === 'time' ? goal.amount : 30,
                          harder.progression.timeCapSec
                      ),
                  }
            return decision(
                ctx,
                this.id,
                'switchHarder',
                `상한까지 해냈어요. 다음 주는 ${josa(harder.name, '으로/로')} 바꿔요.`,
                {
                    switchTo: harder.id,
                    change: { sets: Math.max(1, limits.maxSets - 1), target },
                }
            )
        }
        return decision(
            ctx,
            this.id,
            'hold',
            '상한까지 해냈어요. 더 어려운 변형을 추가하면 이어서 올릴 수 있어요.'
        )
    },
}

/**
 * Timed step: +5 % (RPE 7–8) or +10 % (RPE ≤ 6), rounded *down* to 5 s when that stays
 * within the band, never above +10 % and at least +1 s (trial #2, M6).
 */
export function nextSeconds(
    amount: number,
    step: number,
    policy: ProgressionPolicy
): number {
    const ceiling = Math.floor(amount * (1 + policy.timeStepBig))
    const raw = amount * (1 + step)
    const rounded = Math.floor(raw / policy.timeRounding) * policy.timeRounding
    const candidate = rounded > amount ? rounded : Math.ceil(raw)
    return Math.min(ceiling, Math.max(amount + 1, candidate))
}

/**
 * Weeks the goal has stood at its current amount, the reviewed week included.
 */
function weeksAtGoal(ctx: RuleContext): number {
    const days =
        ctx.week.weekStart.toEpochDay() - ctx.week.goal.validFrom.toEpochDay()
    return Math.max(1, Math.floor(days / 7) + 1)
}

/**
 * Trial #3, N8: when a goal is so small that one unit (+1 s, +1 rep) is more than the
 * weekly cap, the capped step rounds to nothing and the goal could never grow. Then +1
 * is allowed once the goal has stood long enough that the average weekly growth stays
 * within the cap (5 s at 10 %: +1 s every 2 weeks).
 */
function smallStep(
    capped: number,
    amount: number,
    cap: number,
    ctx: RuleContext
): number {
    if (capped > amount) return capped
    const weeksNeeded = Math.ceil(1 / (amount * cap))
    return weeksAtGoal(ctx) >= weeksNeeded ? amount + 1 : amount
}

/** All sets met with room to spare and RPE ≤ 8: reps +1/+2, time +5–10 %. */
export const IncreaseRule: ProgressionRule = {
    id: 'increase',
    decide(ctx) {
        const { goal, exercise } = ctx.week
        const m = ctx.metrics
        const p = ctx.policy
        if (!m.allMet || m.rpe > p.easyRpe) return undefined
        const amount = goal.amount
        let next: number
        let reason: string
        if (goal.target.type === 'reps') {
            // ACSM: increase when 1–2 reps beyond the target are possible.
            if (m.minSurplus < 1) return undefined
            next = Math.min(
                exercise.progression.repCap,
                amount + (m.minSurplus >= 2 && m.rpe <= p.bigStepRpe ? 2 : 1)
            )
            reason = `${setsPhrase(goal.sets)} 여유 있게 달성했어요.`
        } else {
            // Timed sets stop at the target, so a recorded RPE is the room-to-spare signal.
            if (!m.rpeKnown && m.rpe > p.bigStepRpe) return undefined
            const step = m.rpe <= p.bigStepRpe ? p.timeStepBig : p.timeStepSmall
            next = Math.min(
                exercise.progression.timeCapSec,
                smallStep(
                    nextSeconds(amount, step, p),
                    amount,
                    p.timeStepBig,
                    ctx
                )
            )
            reason =
                goal.sets > 1
                    ? `${goal.sets}세트 모두 채웠어요.`
                    : '목표 시간을 채웠어요.'
        }
        if (exercise.modality === 'aerobic') {
            const capped = Math.floor(amount * (1 + p.aerobicWeeklyCap))
            next = Math.min(
                next,
                smallStep(capped, amount, p.aerobicWeeklyCap, ctx)
            )
        }
        if (p.weeklyIncreaseCap !== undefined) {
            const capped = Math.floor(amount * (1 + p.weeklyIncreaseCap))
            next = Math.min(
                next,
                smallStep(capped, amount, p.weeklyIncreaseCap, ctx)
            )
        }
        if (next <= amount) return undefined
        return decision(ctx, this.id, 'increase', reason, {
            change: { target: Targets.withAmount(goal.target, next) },
        })
    },
}

export const DefaultHoldRule: ProgressionRule = {
    id: 'default-hold',
    decide(ctx) {
        const reason = ctx.metrics.allMet
            ? '목표를 채웠어요. 한 주 더 안정적으로 해 보고 올려요.'
            : '같은 목표로 한 주 더 해요.'
        return decision(ctx, this.id, 'hold', reason)
    },
}

/**
 * The spec's rule table in priority order. Safety first (pain), then weeks that say
 * nothing about the goal (not done, only light doses), schedule problems, recovery,
 * cuts, holds, and only then increases.
 */
export const DEFAULT_RULES: readonly ProgressionRule[] = Object.freeze([
    PainRedRule,
    SoreAreaRule,
    EquipmentRule,
    LongBreakRule,
    NotPerformedRule,
    AdjustedWeekRule,
    ConsistencyGateRule,
    DeloadReturnRule,
    DeloadRule,
    UnderperformRule,
    HoldRule,
    RepCapRule,
    IncreaseRule,
    DefaultHoldRule,
])

export class RuleChain {
    constructor(
        private readonly rules: readonly ProgressionRule[] = DEFAULT_RULES
    ) {}

    decide(ctx: RuleContext): ProgressionDecision {
        for (const rule of this.rules) {
            const result = rule.decide(ctx)
            if (result) return result
        }
        return DefaultHoldRule.decide(ctx) as ProgressionDecision
    }
}
