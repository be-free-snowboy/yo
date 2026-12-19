import {
    ActionPlans,
    parseId,
    Result,
    type ActionPlan,
    type ValidationError,
} from '@yo/domain'
import { D, type Infer } from '../codec/decoder'

export const ACTION_PLAN_DATA = D.object({
    id: D.string(),
    weekday: D.string(),
    /** "HH:mm" */
    time: D.string(),
    place: D.string(),
    enabled: D.boolean(),
})

/** Plain, JSON-safe form of an `ActionPlan`. */
export type ActionPlanData = Infer<typeof ACTION_PLAN_DATA>

/** `ActionPlan` ⇄ `ActionPlanData`; rehydration goes through `ActionPlans.create`. */
export class ActionPlanCodec {
    toData(plan: ActionPlan): ActionPlanData {
        return {
            id: plan.id,
            weekday: plan.weekday,
            time: plan.time.toString(),
            place: plan.place,
            enabled: plan.enabled,
        }
    }

    toDomain(data: ActionPlanData): Result<ActionPlan, ValidationError> {
        const id = parseId<'ActionPlan'>(data.id)
        if (!id.ok) return Result.err(id.error)
        return ActionPlans.create({ ...data, id: id.value })
    }
}
