import { BODY_AREA_NAMES } from '../progression/rules'
import { Targets, type ExerciseId, type GoalHistory } from '@yo/domain'
import { WeekMetrics } from '../progression/exercise-week'
import { GoalTrend } from '../progression/goal-trend'
import {
    DEFAULT_PROGRESSION_POLICY,
    type ProgressionPolicy,
} from '../progression/policy'
import type { GoalDiff, WeeklyReview } from '../progression/weekly-review'
import { josa } from '../voice/josa'
import type { Rings } from './rings'

export interface WeeklyFeedback {
    /** Three sentences: this week's result, one strength, one change (spec "피드백"). */
    readonly sentences: readonly [string, string, string]
    /** One line per exercise, e.g. "스텝업: 3주 연속 목표 달성, 다음 주 세트당 +2회". */
    readonly perExercise: readonly string[]
    /** Exercises whose camera count was corrected often (re-record suggestion). */
    readonly recountHints: readonly string[]
}

const pct = (r: number) => `${Math.round(Math.min(r, 1) * 100)}%`
const sign = (n: number) => (n > 0 ? `+${n}` : `−${-n}`)

/**
 * Template feedback from the rule engine's results. Works without AI; an AI provider may
 * later rewrite the same facts in more natural sentences (spec).
 */
export class WeeklyFeedbackComposer {
    constructor(
        private readonly policy: ProgressionPolicy = DEFAULT_PROGRESSION_POLICY,
        /** Correction share above which re-recording is suggested (spec: frequent fixes). */
        private readonly recountAbove = 0.15
    ) {}

    compose(
        review: WeeklyReview,
        rings: Rings,
        histories: ReadonlyMap<ExerciseId, GoalHistory>
    ): WeeklyFeedback {
        const lines: string[] = []
        const hints: string[] = []
        let best: { name: string; streak: number } | undefined
        for (const week of review.weeks) {
            const metrics = WeekMetrics.of(week, this.policy.assumedRpe)
            const history = histories.get(week.exercise.id)
            const streak = metrics.allMet
                ? 1 +
                  (history
                      ? new GoalTrend(history).increaseStreak(week.weekStart)
                      : 0)
                : 0
            const result =
                metrics.performedSets === 0
                    ? '이번 주는 못 했어요'
                    : metrics.expectedSets === 0
                      ? '가볍게 했어요'
                      : streak >= 2
                        ? `${streak}주 연속 목표 달성`
                        : metrics.allMet
                          ? '목표 달성'
                          : `목표의 ${pct(metrics.completion)} 달성`
            const diff = review.diffs.find(
                (d) => d.exerciseId === week.exercise.id
            )
            // An archived exercise is the user's choice, not a missed week.
            lines.push(
                diff?.decision.ruleId === 'archived'
                    ? `${week.exercise.name}: 보관해서 다음 주부터 빠짐`
                    : `${week.exercise.name}: ${result}, 다음 주 ${diff ? changePhrase(diff) : '유지'}`
            )
            if (metrics.correctionRate > this.recountAbove)
                hints.push(
                    `${week.exercise.name}: 카운트 보정이 많았어요, 동작을 다시 등록해 보세요.`
                )
            if (streak > 0 && (!best || streak > best.streak))
                best = { name: week.exercise.name, streak }
        }
        for (const diff of review.diffs.filter(
            (d) => d.decision.action === 'resume'
        ))
            lines.push(
                `${diff.name}: 쉬었던 운동, 다음 주 ${changePhrase(diff)}`
            )
        for (const diff of review.diffs.filter(
            (d) => d.decision.action === 'add'
        ))
            lines.push(`${diff.name}: 새로 등록한 운동, 다음 주부터 시작`)
        return {
            sentences: [
                this.result(review, rings),
                this.strength(review, rings, best),
                this.change(review),
            ],
            perExercise: lines,
            recountHints: hints,
        }
    }

    private result(review: WeeklyReview, rings: Rings): string {
        const { plannedDays, trainedDays } = review.adherence
        return `이번 주는 계획한 ${plannedDays}일 중 ${trainedDays}일 운동했고, 세트 목표의 ${pct(rings.achievement)}를 채웠어요.`
    }

    private strength(
        review: WeeklyReview,
        rings: Rings,
        best: { name: string; streak: number } | undefined
    ): string {
        if (best && best.streak >= 2)
            return `${josa(best.name, '은/는')} ${best.streak}주 연속 목표를 해냈어요.`
        if (review.adherence.ratio >= 1 && review.adherence.plannedDays > 0)
            return '계획한 날을 하루도 빠지지 않았어요.'
        if (best) return `${josa(best.name, '은/는')} 모든 세트를 채웠어요.`
        if (rings.completedSets > 0)
            return `${rings.completedSets}세트를 해냈어요. 움직인 날이 쌓이고 있어요.`
        return '다시 시작하는 것만으로 충분해요.'
    }

    private change(review: WeeklyReview): string {
        if (review.restart) return review.restart.reason
        if (review.scheduleSuggestion)
            return `다음 주는 ${review.scheduleSuggestion.reason}`
        const stopped = review.diffs.find((d) => d.decision.stopped)
        if (stopped) return changeSentence(stopped)
        const order = [
            'switchHarder',
            'addSet',
            'increase',
            'restore',
            'resume',
            'add',
            'decrease',
            'deload',
            'switchEasier',
        ]
        // Rule-engine changes first; a held goal that changed shape (user edit, template
        // removed) comes after them (trial #3).
        const rank = (d: GoalDiff) => {
            const i = order.indexOf(d.decision.action)
            return i === -1 ? order.length : i
        }
        const changed = review.diffs
            .filter((d) => d.changed)
            .toSorted((a, b) => rank(a) - rank(b))
        const first = changed[0]
        return first
            ? changeSentence(first)
            : '다음 주도 같은 목표로 몸을 적응시켜요.'
    }
}

/** A short noun phrase for the per-exercise line: "세트당 +2회", "+5초", "스쿼트로 변경". */
export function changePhrase(diff: GoalDiff): string {
    const { before, after, decision } = diff
    const area = decision.area ? BODY_AREA_NAMES[decision.area] : undefined
    if (!after) {
        // Why it leaves is part of the line (trial #5, P14): pain is named.
        if (decision.ruleId === 'pain-red') return '통증으로 휴식'
        if (decision.ruleId === 'archived') return '보관해서 빠짐'
        if (decision.ruleId === 'sore-area' && area)
            return `${area} 부담으로 빠짐`
        if (decision.ruleId === 'equipment') return '도구가 없어 빠짐'
        return '휴식'
    }
    if (decision.action === 'resume') return '가볍게 다시 시작'
    if (decision.action === 'add') return '새로 시작'
    if (after.exerciseId !== diff.exerciseId) {
        if (decision.ruleId === 'pain-red')
            return `통증 때문에 ${josa(after.name, '으로/로')} 가볍게`
        if (decision.ruleId === 'sore-area' && area)
            return `${area} 때문에 ${josa(after.name, '으로/로')} 변경`
        return decision.action === 'switchEasier' &&
            decision.ruleId !== 'equipment'
            ? `${josa(after.name, '으로/로')} 가볍게`
            : `${josa(after.name, '으로/로')} 변경`
    }
    if (!diff.changed || !before) return '유지'
    if (decision.ruleId === 'long-break') return '가볍게 다시 시작'
    if (decision.action === 'deload') return '회복 주간'
    if (decision.action === 'restore') return '이전 목표로 복귀'
    const parts: string[] = []
    if (after.sets !== before.sets)
        parts.push(`세트 ${sign(after.sets - before.sets)}`)
    const delta = Targets.amount(after.target) - Targets.amount(before.target)
    if (after.target.type !== before.target.type)
        parts.push(
            `${Targets.amount(after.target)}${after.target.type === 'time' ? '초' : '회'} 목표로 변경`
        )
    else if (delta !== 0)
        parts.push(
            after.target.type === 'reps'
                ? `세트당 ${sign(delta)}회`
                : `${sign(delta)}초`
        )
    return parts.join(', ') || '유지'
}

/** One full sentence for the "change" line, worded per action (trial #2, m2). */
export function changeSentence(diff: GoalDiff): string {
    const { name, after, decision } = diff
    const subject = josa(name, '은/는')
    const object = josa(name, '을/를')
    const consult = '계속 아프면 전문가와 상담해 보세요.'
    switch (decision.action) {
        case 'remove':
            if (decision.ruleId === 'archived')
                return `${subject} 보관해서 다음 주 계획에서 빠져요.`
            if (
                decision.ruleId === 'sore-area' ||
                decision.ruleId === 'equipment'
            )
                return `${subject} ${decision.reason}`
            return `${subject} 통증 때문에 다음 주에 쉬어 가요. ${consult}`
        case 'add':
            return `새로 등록한 ${object} 다음 주부터 시작해요.`
        case 'switchEasier':
            if (
                decision.ruleId === 'sore-area' ||
                decision.ruleId === 'equipment'
            )
                return `다음 주에는 ${subject} ${decision.reason}`
            return `${subject} 통증 때문에 다음 주에 ${josa(after?.name ?? '', '으로/로')} 가볍게 해요. ${consult}`
        case 'switchHarder':
            return `다음 주에는 ${object} ${josa(after?.name ?? '', '으로/로')} 바꿔서 해요.`
        case 'addSet':
            return `다음 주에는 ${object} 한 세트 더 해요.`
        case 'restore':
            return `회복 주간을 마쳤어요. 다음 주에는 ${name} 이전 목표로 돌아가요.`
        case 'resume':
            return `쉬었던 ${object} 다음 주에 가볍게 다시 시작해요. ${consult.replace('계속', '다시')}`
        case 'deload':
            // The week after a long break may already be under way (comeback), so the
            // sentence names no week (trial #4, I1).
            return decision.ruleId === 'long-break'
                ? `오래 쉬었으니 ${object} 가볍게 다시 시작해요.`
                : `다음 주는 ${name} 회복 주간이에요.`
        case 'increase':
            return `다음 주에는 ${name} ${josa(changePhrase(diff), '으로/로')} 올려요.`
        case 'decrease':
            return `다음 주에는 ${name} ${josa(changePhrase(diff), '으로/로')} 맞춰요.`
        default: {
            // A held goal: unchanged, a user's own edit, or a reps goal turned into a
            // timed one. Never "…변경으로 해요" or "유지로 해요" (trial #3).
            const phrase = changePhrase(diff)
            if (phrase === '유지')
                return `다음 주에도 ${name} 같은 목표로 해요.`
            if (phrase.endsWith('변경'))
                return `다음 주에는 ${object} ${phrase.slice(0, -'변경'.length).trimEnd()} 바꿔요.`
            return `다음 주에는 ${name} ${josa(phrase, '으로/로')} 해요.`
        }
    }
}
