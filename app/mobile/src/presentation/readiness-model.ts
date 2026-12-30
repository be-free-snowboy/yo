import type { ReadinessResult } from '@yo/application'
import type { ProgramItem } from '@yo/coach'
import type { Tone } from '@yo/ui'
import { ko } from '../copy/ko'
import { formatDose, minutesOf } from './format'

export interface AdjustedRow {
    readonly key: string
    readonly name: string
    readonly dose: string
    readonly adjustment?: string
}

export interface ReadinessModel {
    readonly headline: string
    readonly reason: string
    readonly tone: Tone
    readonly rows: readonly AdjustedRow[]
    readonly estimatedLabel: string
    /** The day is poor: offer the 5-minute version first. */
    readonly minimumLabel?: string
}

const TONE: Readonly<Record<ReadinessResult['assessment']['level'], Tone>> = {
    good: 'success',
    caution: 'warning',
    poor: 'danger',
}

const row = (item: ProgramItem): AdjustedRow => ({
    key: item.exercise.id,
    name: item.exercise.name,
    dose: formatDose(item.dose.sets, item.dose.target),
    ...(item.adjustment !== undefined ? { adjustment: item.adjustment } : {}),
})

/** "오늘 컨디션 체크" result: the assessment and today's adjusted workout, as shown. */
export function toReadinessModel(result: ReadinessResult): ReadinessModel {
    const level = result.assessment.level
    return {
        headline: ko.readiness.level[level],
        reason: result.assessment.reason,
        tone: TONE[level],
        rows: result.items.map(row),
        estimatedLabel: ko.today.estimated(minutesOf(result.estimatedSeconds)),
        ...(result.minimum
            ? {
                  minimumLabel: `${ko.readiness.startMinimum} · ${ko.common.minutes(
                      minutesOf(result.minimum.estimatedSeconds)
                  )}`,
              }
            : {}),
    }
}
