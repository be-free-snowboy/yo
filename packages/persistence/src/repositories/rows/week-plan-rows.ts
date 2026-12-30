import { WEEKDAYS, type WeekPlan } from '@yo/domain'
import { WEEK_PLAN_DATA, WeekPlanCodec } from '../../records/week-plan-record'
import type { SqlRow, SqlValue } from '../../sql/sql-database'
import { StatementBuilder, type RowValues } from '../../sql/statements'
import { CorruptionGuard, nullable, rowIdOf } from './corruption-guard'

const PLAN_COLUMNS = ['id', 'week_start', 'status', 'rationale'] as const
const ITEM_COLUMNS = ['plan_id', 'weekday', 'position', 'set_piece_id'] as const
type PlanColumn = (typeof PLAN_COLUMNS)[number]

/**
 * `week_plans` + `week_plan_items` ⇄ `WeekPlan`. Each weekday's goals are rows
 * ordered by `position`, so they are queryable ("which plans use this goal").
 */
export class WeekPlanRows {
    readonly plans = new StatementBuilder<PlanColumn>(
        'week_plans',
        PLAN_COLUMNS
    )
    readonly items = new StatementBuilder('week_plan_items', ITEM_COLUMNS)
    private readonly guard = new CorruptionGuard('week_plans')
    private readonly codec = new WeekPlanCodec()

    toRow(plan: WeekPlan): RowValues<PlanColumn> {
        return {
            id: plan.id,
            week_start: plan.weekStart.toString(),
            status: plan.status,
            rationale: plan.rationale ?? null,
        }
    }

    itemParams(plan: WeekPlan): SqlValue[][] {
        return WEEKDAYS.flatMap((day) =>
            plan.days[day].map((pieceId, position) => [
                plan.id,
                day,
                position,
                pieceId,
            ])
        )
    }

    /** `items` are this plan's item rows ordered by weekday and position. */
    fromRows(row: SqlRow, items: readonly SqlRow[]): WeekPlan {
        const id = rowIdOf(row.id)
        const days: Record<string, SqlValue[]> = Object.fromEntries(
            WEEKDAYS.map((d) => [d, []])
        )
        for (const item of items) {
            const list =
                typeof item.weekday === 'string'
                    ? days[item.weekday]
                    : undefined
            if (list === undefined)
                throw this.guard.corrupt(
                    id,
                    `item has invalid weekday ${String(item.weekday)}`
                )
            list.push(item.set_piece_id ?? null)
        }
        const data = this.guard.shape(id, WEEK_PLAN_DATA, {
            id: row.id,
            weekStart: row.week_start,
            days,
            status: row.status,
            rationale: nullable(row.rationale),
        })
        return this.guard.domain(id, this.codec.toDomain(data))
    }
}
