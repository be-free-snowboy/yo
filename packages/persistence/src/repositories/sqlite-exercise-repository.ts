import type { ExerciseRepository } from '@yo/application'
import type { Exercise, ExerciseId } from '@yo/domain'
import type { SqlDatabase } from '../sql/sql-database'
import { selectIn } from './batch'
import { ExerciseRows } from './rows/exercise-rows'

/**
 * Exercises, upserted by id. Archiving hides an exercise from `list` but keeps it
 * readable by id, so reports over old sessions and goals still resolve it.
 */
export class SqliteExerciseRepository implements ExerciseRepository {
    private readonly rows = new ExerciseRows()

    constructor(private readonly db: SqlDatabase) {}

    async get(id: ExerciseId): Promise<Exercise | undefined> {
        const row = await this.db.get('SELECT * FROM exercises WHERE id = ?', [
            id,
        ])
        return row && this.rows.fromRow(row)
    }

    /** Active (not archived) exercises by name. */
    async list(): Promise<Exercise[]> {
        const rows = await this.db.all(
            'SELECT * FROM exercises WHERE archived = 0 ORDER BY name, id'
        )
        return rows.map((row) => this.rows.fromRow(row))
    }

    /** Exercises by id, archived ones included; unknown ids are absent from the map. */
    async getMany(
        ids: readonly ExerciseId[]
    ): Promise<Map<ExerciseId, Exercise>> {
        const unique = [...new Set(ids)]
        const rows = await selectIn(
            this.db,
            'SELECT * FROM exercises WHERE id IN (%IN%)',
            unique
        )
        const map = new Map<ExerciseId, Exercise>()
        for (const row of rows) {
            const exercise = this.rows.fromRow(row)
            map.set(exercise.id, exercise)
        }
        return map
    }

    /** Every exercise with its archived flag, by id (backups). */
    async allWithStatus(): Promise<
        { exercise: Exercise; archived: boolean }[]
    > {
        const rows = await this.db.all('SELECT * FROM exercises ORDER BY id')
        return rows.map((row) => ({
            exercise: this.rows.fromRow(row),
            archived: this.rows.isArchived(row),
        }))
    }

    /** Insert or update; never changes the archived flag. */
    async save(exercise: Exercise): Promise<void> {
        const s = this.rows.statements
        await this.db.run(
            s.upsert(['id'], ['archived']),
            s.values(this.rows.toRow(exercise))
        )
    }

    /** Idempotent; archiving an unknown id does nothing. */
    async archive(id: ExerciseId): Promise<void> {
        await this.db.run('UPDATE exercises SET archived = 1 WHERE id = ?', [
            id,
        ])
    }
}
