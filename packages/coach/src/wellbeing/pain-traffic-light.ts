import type { PainLight, PainScore } from '@yo/domain'

/**
 * Pain-monitoring thresholds (spec "통증 신호등"; Shirley Ryan AbilityLab pain
 * monitoring model). Configurable because clinicians use different cut-offs.
 */
export interface PainPolicy {
    /** Pain up to this after the session is acceptable (green). */
    readonly greenMax: number
    /** Pain up to this is a warning (yellow); above it is red. */
    readonly yellowMax: number
    /** Next-morning pain this much above post-session pain is red. */
    readonly morningRiseRed: number
}

export const DEFAULT_PAIN_POLICY: PainPolicy = {
    greenMax: 2,
    yellowMax: 5,
    morningRiseRed: 2,
}

export interface PainReport {
    readonly after: PainScore
    readonly nextMorning?: PainScore
    /** The user's usual pain level (from readiness checks); defaults to 0. */
    readonly baseline?: number
}

export interface PainVerdict {
    readonly light: PainLight
    /** One-line reason for the user. */
    readonly reason: string
    /** Red: progression stops and professional advice is recommended (P3). */
    readonly seekAdvice: boolean
}

/**
 * Green — continue, small increases allowed. Yellow — hold the current goal.
 * Red — stop progressing this exercise, drop it from next week, suggest a professional.
 *
 * Without the next-morning answer the verdict is provisional (from post-session pain
 * only) and is re-evaluated when the morning check arrives.
 */
export class PainTrafficLight {
    constructor(private readonly policy: PainPolicy = DEFAULT_PAIN_POLICY) {}

    classify(report: PainReport): PainVerdict {
        const { greenMax, yellowMax, morningRiseRed } = this.policy
        const baseline = report.baseline ?? 0
        const morning = report.nextMorning
        const worst = Math.max(report.after, morning ?? 0)
        if (worst > yellowMax)
            return red(
                `통증 ${worst}/10이에요. 이 운동은 쉬고 전문가와 상담해 보세요.`
            )
        if (morning !== undefined && morning - report.after >= morningRiseRed) {
            return red(
                '다음날 아침 통증이 더 심해졌어요. 이 운동은 쉬고 전문가와 상담해 보세요.'
            )
        }
        // The usual (baseline) pain only relaxes the morning check; it never widens green
        // (Architecture §5: "≤ 2 and back to baseline next morning"; trial #2, M7).
        const notBack = morning !== undefined && morning > baseline
        if (report.after > greenMax || notBack) {
            return {
                light: 'yellow',
                reason: notBack
                    ? '다음날 아침 통증이 평소로 돌아오지 않았어요. 목표를 그대로 유지해요.'
                    : '통증이 남아 있어요. 목표를 그대로 유지해요.',
                seekAdvice: false,
            }
        }
        return {
            light: 'green',
            reason: '통증이 괜찮아요. 계속 진행해요.',
            seekAdvice: false,
        }
    }
}

function red(reason: string): PainVerdict {
    return { light: 'red', reason, seekAdvice: true }
}
