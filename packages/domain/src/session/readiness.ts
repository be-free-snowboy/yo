import { Result } from '../shared/result'
import { ValidationError } from '../shared/errors'
import { PainScore } from '../shared/values'

/** 1 = good, 2 = so-so, 3 = bad. */
export type ReadinessLevel = 1 | 2 | 3

const isLevel = (n: number): n is ReadinessLevel =>
    n === 1 || n === 2 || n === 3

/** The three-tap check before a workout (sleep, fatigue, pain). */
export interface ReadinessCheck {
    readonly sleep: ReadinessLevel
    readonly fatigue: ReadinessLevel
    readonly pain: PainScore
}

export const ReadinessChecks = {
    parse(raw: {
        sleep: number
        fatigue: number
        pain: number
    }): Result<ReadinessCheck, ValidationError> {
        if (!isLevel(raw.sleep) || !isLevel(raw.fatigue)) {
            return Result.err(
                new ValidationError(
                    'readiness.level',
                    'sleep and fatigue must be 1, 2 or 3'
                )
            )
        }
        return PainScore.parse(raw.pain).map((pain) =>
            Object.freeze({
                sleep: raw.sleep as ReadinessLevel,
                fatigue: raw.fatigue as ReadinessLevel,
                pain,
            })
        )
    },
} as const
