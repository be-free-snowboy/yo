import {
    emptyWeekDays,
    LocalDate,
    parseId,
    Result,
    WEEKDAYS,
    WeekPlan,
    type ValidationError,
} from '@yo/domain'
import { D, type Infer } from '../codec/decoder'
import { PLAN_STATUSES } from './enums'
import { present } from './ids'

export const WEEK_PLAN_DATA = D.object({
    id: D.string(),
    weekStart: D.string(),
    days: D.record(WEEKDAYS, D.array(D.string())),
    status: D.oneOf(PLAN_STATUSES),
    rationale: D.string().optional(),
})

/** Plain, JSON-safe form of a `WeekPlan`. */
export type WeekPlanData = Infer<typeof WEEK_PLAN_DATA>

/** `WeekPlan` ⇄ `WeekPlanData`; rehydration goes through `WeekPlan.create`. */
export class WeekPlanCodec {
    toData(plan: WeekPlan): WeekPlanData {
        const days = emptyWeekDays()
        for (const day of WEEKDAYS) days[day] = [...plan.days[day]]
        return {
            id: plan.id,
            weekStart: plan.weekStart.toString(),
            days,
            status: plan.status,
            ...present('rationale', plan.rationale),
        }
    }

    toDomain(data: WeekPlanData): Result<WeekPlan, ValidationError> {
        const id = parseId<'WeekPlan'>(data.id)
        if (!id.ok) return Result.err(id.error)
        const weekStart = LocalDate.parse(data.weekStart)
        if (!weekStart.ok) return Result.err(weekStart.error)
        const days = emptyWeekDays()
        for (const day of WEEKDAYS) {
            for (const raw of data.days[day]) {
                const pieceId = parseId<'SetPiece'>(raw)
                if (!pieceId.ok) return Result.err(pieceId.error)
                days[day].push(pieceId.value)
            }
        }
        return WeekPlan.create({
            id: id.value,
            weekStart: weekStart.value,
            days,
            status: data.status,
            ...present('rationale', data.rationale),
        })
    }
}
