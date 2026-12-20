import { Result } from '../shared/result'
import { ValidationError } from '../shared/errors'
import type { ActionPlanId } from '../shared/ids'
import { TimeOfDay } from '../shared/values'
import { Weekdays, type Weekday } from '../shared/weekday'

/**
 * An implementation intention: "on <weekday> at <time>, in <place>" (spec "실행 계획").
 * Drives a local reminder so starting does not depend on memory.
 */
export interface ActionPlan {
    readonly id: ActionPlanId
    readonly weekday: Weekday
    readonly time: TimeOfDay
    readonly place: string
    readonly enabled: boolean
}

const PLACE_MAX = 40

export const ActionPlans = {
    create(input: {
        id: ActionPlanId
        weekday: string
        time: string
        place: string
        enabled?: boolean
    }): Result<ActionPlan, ValidationError> {
        const weekday = Weekdays.parse(input.weekday)
        if (!weekday.ok) return Result.err(weekday.error)
        const time = TimeOfDay.parse(input.time)
        if (!time.ok) return Result.err(time.error)
        const place = input.place.trim()
        if (place.length > PLACE_MAX) {
            return Result.err(
                new ValidationError(
                    'action_plan.place',
                    `place must be at most ${PLACE_MAX} characters`
                )
            )
        }
        return Result.ok(
            Object.freeze({
                id: input.id,
                weekday: weekday.value,
                time: time.value,
                place,
                enabled: input.enabled ?? true,
            })
        )
    },
} as const
