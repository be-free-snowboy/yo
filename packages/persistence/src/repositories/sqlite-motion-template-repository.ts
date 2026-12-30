import type { MotionTemplateRepository } from '@yo/application'
import type { ExerciseId, MotionTemplate, TemplateId } from '@yo/domain'
import type { SqlDatabase } from '../sql/sql-database'
import { MotionTemplateRows } from './rows/motion-template-rows'

/** Motion templates, one row per version; upserted by id. */
export class SqliteMotionTemplateRepository implements MotionTemplateRepository {
    private readonly rows = new MotionTemplateRows()

    constructor(private readonly db: SqlDatabase) {}

    async get(id: TemplateId): Promise<MotionTemplate | undefined> {
        const row = await this.db.get(
            'SELECT * FROM motion_templates WHERE id = ?',
            [id]
        )
        return row && this.rows.fromRow(row)
    }

    async latestFor(
        exerciseId: ExerciseId
    ): Promise<MotionTemplate | undefined> {
        const row = await this.db.get(
            'SELECT * FROM motion_templates WHERE exercise_id = ? ORDER BY version DESC LIMIT 1',
            [exerciseId]
        )
        return row && this.rows.fromRow(row)
    }

    /** Every template, by exercise and version (backups). */
    async all(): Promise<MotionTemplate[]> {
        const rows = await this.db.all(
            'SELECT * FROM motion_templates ORDER BY exercise_id, version'
        )
        return rows.map((row) => this.rows.fromRow(row))
    }

    async save(template: MotionTemplate): Promise<void> {
        const s = this.rows.statements
        await this.db.run(s.upsert(['id']), s.values(this.rows.toRow(template)))
    }
}
