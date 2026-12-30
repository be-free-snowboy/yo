import type { ActionPlan } from '@yo/domain'
import {
    ACTION_PLAN_DATA,
    ActionPlanCodec,
} from '../../records/action-plan-record'
import type { SqlRow } from '../../sql/sql-database'
import { StatementBuilder, type RowValues } from '../../sql/statements'
import { CorruptionGuard, flag, rowIdOf } from './corruption-guard'

const COLUMNS = ['id', 'weekday', 'time', 'place', 'enabled'] as const
type Column = (typeof COLUMNS)[number]

/** `action_plans` table ⇄ `ActionPlan`. */
export class ActionPlanRows {
    readonly statements = new StatementBuilder<Column>('action_plans', COLUMNS)
    private readonly guard = new CorruptionGuard('action_plans')
    private readonly codec = new ActionPlanCodec()

    toRow(plan: ActionPlan): RowValues<Column> {
        const data = this.codec.toData(plan)
        return { ...data, enabled: data.enabled ? 1 : 0 }
    }

    fromRow(row: SqlRow): ActionPlan {
        const id = rowIdOf(row.id)
        const data = this.guard.shape(id, ACTION_PLAN_DATA, {
            id: row.id,
            weekday: row.weekday,
            time: row.time,
            place: row.place,
            enabled: flag(row.enabled),
        })
        return this.guard.domain(id, this.codec.toDomain(data))
    }
}
