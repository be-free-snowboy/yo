import { Targets, type ReadinessCheck } from '@yo/domain'
import type { ProgramItem } from '../session/workout-program'

export type ReadinessLevel = 'good' | 'caution' | 'poor'

export interface ReadinessAssessment {
    readonly level: ReadinessLevel
    readonly reason: string
    /** Offer the 5-minute minimum session instead of the full workout. */
    readonly suggestMinimum: boolean
}

/**
 * Today's readiness from the three taps (spec "오늘 컨디션 체크"). 1 = good … 3 = bad;
 * pain 0–10.
 */
export class ReadinessAssessor {
    assess(check: ReadinessCheck): ReadinessAssessment {
        const bad = [check.sleep, check.fatigue].filter((v) => v === 3).length
        if (check.pain >= 5 || bad === 2) {
            return {
                level: 'poor',
                reason:
                    check.pain >= 5
                        ? '통증이 있어서 오늘은 가볍게 해요.'
                        : '많이 피곤한 날이라 가볍게 해요.',
                suggestMinimum: true,
            }
        }
        if (
            bad === 1 ||
            check.pain >= 3 ||
            (check.sleep === 2 && check.fatigue === 2)
        ) {
            return {
                level: 'caution',
                reason: '컨디션에 맞춰 세트를 하나 줄였어요.',
                suggestMinimum: false,
            }
        }
        return {
            level: 'good',
            reason: '컨디션 좋아요. 계획대로 해요.',
            suggestMinimum: false,
        }
    }
}

/** Finds the easier variant's item for today, if the user has one set up. */
export type VariantResolver = (item: ProgramItem) => ProgramItem | undefined

/**
 * Adapts today's dose to readiness (P2). Goals are untouched; only `dose` changes and
 * each change carries its reason.
 * * caution: −1 set on strength exercises with more than one set.
 * * poor: −1 set, −20 % target (never below 1), and the easier variant where one exists.
 */
export class ReadinessAdjuster {
    adjust(
        items: readonly ProgramItem[],
        assessment: ReadinessAssessment,
        easierVariant: VariantResolver = () => undefined
    ): ProgramItem[] {
        if (assessment.level === 'good') return [...items]
        return items.map((original) => {
            // A caution day trims strength work only (Architecture §5); aerobic,
            // isometric and mobility work is already gentle (trial #2, m4).
            if (
                assessment.level === 'caution' &&
                original.exercise.modality !== 'strength'
            )
                return original
            const item =
                assessment.level === 'poor'
                    ? (easierVariant(original) ?? original)
                    : original
            const sets = Math.max(1, item.dose.sets - 1)
            const amount = Targets.amount(item.dose.target)
            const scaled =
                assessment.level === 'poor'
                    ? Math.max(1, Math.round(amount * 0.8))
                    : amount
            const swapped = item !== original
            return {
                ...item,
                dose: {
                    ...item.dose,
                    sets,
                    target: Targets.withAmount(item.dose.target, scaled),
                },
                adjustment: swapped
                    ? `${original.exercise.name} 대신 ${item.exercise.name} · ${assessment.reason}`
                    : assessment.reason,
            }
        })
    }
}
