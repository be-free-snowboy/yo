import type { ActionPlanRepository } from '@yo/application'
import { Weekdays, type ActionPlan, type ActionPlanId } from '@yo/domain'
import type { SqlDatabase } from '../sql/sql-database'
import { ActionPlanRows } from './rows/action-plan-rows'

/** Action plans ("weekday + time + place" reminders). */
export class SqliteActionPlanRepository implements ActionPlanRepository {
    private readonly rows = new ActionPlanRows()

    constructor(private readonly db: SqlDatabase) {}

    /** In week order (Monday first), then by time. */
    async list(): Promise<ActionPlan[]> {
        const rows = await this.db.all('SELECT * FROM action_plans')
        return rows
            .map((row) => this.rows.fromRow(row))
            .toSorted(
                (a, b) =>
                    Weekdays.index(a.weekday) - Weekdays.index(b.weekday) ||
                    a.time.minutesOfDay() - b.time.minutesOfDay() ||
                    (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
            )
    }

    async save(plan: ActionPlan): Promise<void> {
        const s = this.rows.statements
        await this.db.run(s.upsert(['id']), s.values(this.rows.toRow(plan)))
    }

    async delete(id: ActionPlanId): Promise<void> {
        await this.db.run('DELETE FROM action_plans WHERE id = ?', [id])
    }
}
