import { Targets } from '@yo/domain'
import { WeekMetrics } from '../progression/exercise-week'
import { GoalTrend } from '../progression/goal-trend'
import {
    DEFAULT_PROGRESSION_POLICY,
    type ProgressionPolicy,
} from '../progression/policy'
import type { GoalDiff, WeeklyReview } from '../progression/weekly-review'
import type { GoalHistory, ExerciseId } from '@yo/domain'
import type { Rings } from './rings'
import { josa } from '../voice/josa'

export interface WeeklyFeedback {
    /** Three sentences: this week's result, one strength, one change (spec "피드백"). */
    readonly sentences: readonly [string, string, string]
    /** One line per exercise, e.g. "스텝업: 3주 연속 목표 달성, 다음 주 세트당 +2회". */
    readonly perExercise: readonly string[]
    /** Exercises whose camera count was corrected often (re-record suggestion). */
    readonly recountHints: readonly string[]
}

const pct = (r: number) => `${Math.round(Math.min(r, 1) * 100)}%`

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
                    : streak >= 2
                      ? `${streak}주 연속 목표 달성`
                      : metrics.allMet
                        ? '목표 달성'
                        : `목표의 ${pct(metrics.completion)} 달성`
            const diff = review.diffs.find(
                (d) => d.exerciseId === week.exercise.id
            )
            lines.push(
                `${week.exercise.name}: ${result}, 다음 주 ${diff ? changePhrase(diff) : '유지'}`
            )
            if (metrics.correctionRate > this.recountAbove)
                hints.push(
                    `${week.exercise.name}: 카운트 보정이 많았어요, 동작을 다시 등록해 보세요.`
                )
            if (streak > 0 && (!best || streak > best.streak))
                best = { name: week.exercise.name, streak }
        }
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
        if (review.scheduleSuggestion)
            return `다음 주는 ${review.scheduleSuggestion.reason}`
        const removed = review.diffs.find((d) => d.decision.stopped)
        if (removed)
            return `${josa(removed.name, '은/는')} 통증 때문에 쉬어 가요. 계속 아프면 전문가와 상담해 보세요.`
        const up = review.diffs.find(
            (d) =>
                d.changed &&
                ['increase', 'addSet', 'switchHarder', 'restore'].includes(
                    d.decision.action
                )
        )
        if (up)
            return `다음 주에는 ${up.name} ${josa(changePhrase(up), '으로/로')} 올려요.`
        const down = review.diffs.find((d) => d.changed)
        if (down)
            return `다음 주에는 ${down.name} ${josa(changePhrase(down), '으로/로')} 맞춰요.`
        return '다음 주도 같은 목표로 몸을 적응시켜요.'
    }
}

const sign = (n: number) => (n > 0 ? `+${n}` : `−${-n}`)

/** "세트당 +2회", "+5초", "세트 +1", "유지", "스쿼트로 변경", "쉬어요". */
export function changePhrase(diff: GoalDiff): string {
    const { before, after, decision } = diff
    if (!after) return '쉬어요'
    if (after.exerciseId !== diff.exerciseId)
        return `${josa(after.name, '으로/로')} 변경`
    if (!diff.changed) return '유지'
    if (decision.action === 'deload') return '회복 주간'
    const parts: string[] = []
    const delta = Targets.amount(after.target) - Targets.amount(before.target)
    if (delta !== 0)
        parts.push(
            after.target.type === 'reps'
                ? `세트당 ${sign(delta)}회`
                : `${sign(delta)}초`
        )
    if (after.sets !== before.sets)
        parts.push(`세트 ${sign(after.sets - before.sets)}`)
    return parts.join(', ')
}
