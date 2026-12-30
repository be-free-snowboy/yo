import type { WeekPlanRepository } from '@yo/application'
import type { LocalDate, PlanId, WeekPlan } from '@yo/domain'
import { PersistenceConflictError } from '../errors'
import type { SqlDatabase, SqlRow } from '../sql/sql-database'
import { groupBy, selectIn } from './batch'
import { WeekPlanRows } from './rows/week-plan-rows'

const ORDERED_ITEMS = `SELECT * FROM week_plan_items WHERE plan_id IN (%IN%)
    ORDER BY plan_id,
        CASE weekday WHEN 'mon' THEN 0 WHEN 'tue' THEN 1 WHEN 'wed' THEN 2
            WHEN 'thu' THEN 3 WHEN 'fri' THEN 4 WHEN 'sat' THEN 5 ELSE 6 END,
        position`

/**
 * Week plans. At most one `active` and one `proposed` plan exist per week start
 * (Yo: one active plan per week); saving a second is a `PersistenceConflictError`,
 * backed by partial unique indexes.
 */
export class SqliteWeekPlanRepository implements WeekPlanRepository {
    private readonly rows = new WeekPlanRows()

    constructor(private readonly db: SqlDatabase) {}

    async get(id: PlanId): Promise<WeekPlan | undefined> {
        const row = await this.db.get('SELECT * FROM week_plans WHERE id = ?', [
            id,
        ])
        return row && (await this.hydrate([row]))[0]
    }

    async activeOn(date: LocalDate): Promise<WeekPlan | undefined> {
        const row = await this.db.get(
            `SELECT * FROM week_plans
             WHERE status = 'active' AND week_start <= ? AND week_start >= ?
             ORDER BY week_start DESC, id LIMIT 1`,
            [date.toString(), date.addDays(-6).toString()]
        )
        return row && (await this.hydrate([row]))[0]
    }

    async confirmedFrom(date: LocalDate): Promise<WeekPlan[]> {
        const rows = await this.db.all(
            `SELECT * FROM week_plans WHERE week_start >= ?
             AND (status = 'active' OR (status = 'archived' AND week_start <= ?))
             ORDER BY week_start, id`,
            [date.addDays(-6).toString(), date.toString()]
        )
        return this.hydrate(rows)
    }

    async proposedFor(weekStart: LocalDate): Promise<WeekPlan | undefined> {
        const row = await this.db.get(
            `SELECT * FROM week_plans WHERE status = 'proposed' AND week_start = ?`,
            [weekStart.toString()]
        )
        return row && (await this.hydrate([row]))[0]
    }

    async between(start: LocalDate, end: LocalDate): Promise<WeekPlan[]> {
        if (start.isAfter(end)) return []
        const rows = await this.db.all(
            `SELECT * FROM week_plans WHERE week_start <= ? AND week_start >= ?
             ORDER BY week_start, id`,
            [end.toString(), start.addDays(-6).toString()]
        )
        return this.hydrate(rows)
    }

    /** Every plan, oldest week first (backups). */
    async all(): Promise<WeekPlan[]> {
        return this.hydrate(
            await this.db.all(
                'SELECT * FROM week_plans ORDER BY week_start, id'
            )
        )
    }

    async save(plan: WeekPlan): Promise<void> {
        await this.db.transaction(async (tx) => {
            if (plan.status !== 'archived') {
                const clash = await tx.get<{ id: string }>(
                    'SELECT id FROM week_plans WHERE week_start = ? AND status = ? AND id <> ?',
                    [plan.weekStart.toString(), plan.status, plan.id]
                )
                if (clash)
                    throw new PersistenceConflictError(
                        `persistence.plan_${plan.status}_exists`,
                        `Week ${plan.weekStart.toString()} already has a ${plan.status} plan (${clash.id})`,
                        { id: plan.id, existing: clash.id }
                    )
            }
            const s = this.rows.plans
            await tx.run(s.upsert(['id']), s.values(this.rows.toRow(plan)))
            await tx.run('DELETE FROM week_plan_items WHERE plan_id = ?', [
                plan.id,
            ])
            const insert = this.rows.items.insert()
            for (const params of this.rows.itemParams(plan))
                await tx.run(insert, params)
        })
    }

    private async hydrate(rows: readonly SqlRow[]): Promise<WeekPlan[]> {
        const items = groupBy(
            await selectIn(
                this.db,
                ORDERED_ITEMS,
                rows.map((row) => row.id ?? null)
            ),
            'plan_id'
        )
        return rows.map((row) =>
            this.rows.fromRows(row, items.get(String(row.id)) ?? [])
        )
    }
}
