import type { SetPieceRepository } from '@yo/application'
import {
    GoalHistory,
    type ExerciseId,
    type LocalDate,
    type SetPiece,
    type SetPieceId,
} from '@yo/domain'
import { PersistenceConflictError } from '../errors'
import type { SqlDatabase, SqlRow } from '../sql/sql-database'
import { SetPieceRows } from './rows/set-piece-rows'
import { SqliteExerciseRepository } from './sqlite-exercise-repository'

/**
 * Goal versions (Yo invariant 4). Every version is its own immutable row: saving an
 * id again with identical content is a no-op, with different content a
 * `PersistenceConflictError` (a trigger enforces the same in SQL).
 */
export class SqliteSetPieceRepository implements SetPieceRepository {
    private readonly rows = new SetPieceRows()
    private readonly exercises: SqliteExerciseRepository

    constructor(private readonly db: SqlDatabase) {
        this.exercises = new SqliteExerciseRepository(db)
    }

    async get(id: SetPieceId): Promise<SetPiece | undefined> {
        const row = await this.db.get('SELECT * FROM set_pieces WHERE id = ?', [
            id,
        ])
        if (!row) return undefined
        const [piece] = await this.hydrate([row])
        return piece
    }

    async historyFor(exerciseId: ExerciseId): Promise<GoalHistory> {
        const rows = await this.db.all(
            'SELECT * FROM set_pieces WHERE exercise_id = ? ORDER BY valid_from, revision',
            [exerciseId]
        )
        return new GoalHistory(exerciseId, await this.hydrate(rows))
    }

    async currentAt(date: LocalDate): Promise<SetPiece[]> {
        const day = date.toString()
        const rows = await this.db.all(
            `SELECT * FROM set_pieces AS sp
             WHERE sp.valid_from <= ?
               AND NOT EXISTS (
                   SELECT 1 FROM set_pieces AS later
                   WHERE later.exercise_id = sp.exercise_id
                     AND later.valid_from <= ?
                     AND (later.valid_from > sp.valid_from
                          OR (later.valid_from = sp.valid_from AND later.revision > sp.revision)))
             ORDER BY sp.exercise_id`,
            [day, day]
        )
        return this.hydrate(rows)
    }

    async save(piece: SetPiece): Promise<void> {
        await this.db.transaction(async (tx) => {
            const { changes } = await tx.run(
                SetPieceRows.INSERT,
                this.rows.insertParams(piece)
            )
            if (changes > 0) return
            const existing = await new SqliteSetPieceRepository(tx).get(
                piece.id
            )
            if (
                existing === undefined ||
                this.rows.fingerprint(existing) !== this.rows.fingerprint(piece)
            ) {
                throw new PersistenceConflictError(
                    'persistence.set_piece_immutable',
                    `Goal version ${piece.id} already exists with different content; revise() creates a new version`,
                    { id: piece.id }
                )
            }
        })
    }

    /** Every stored version, per exercise in revision order (backups). */
    async all(): Promise<SetPiece[]> {
        return this.hydrate(
            await this.db.all(
                'SELECT * FROM set_pieces ORDER BY exercise_id, revision'
            )
        )
    }

    private async hydrate(rows: readonly SqlRow[]): Promise<SetPiece[]> {
        const exercises = await this.exercises.getMany(
            rows.map((row) => this.rows.exerciseIdOf(row) as ExerciseId)
        )
        return rows.map((row) =>
            this.rows.fromRow(
                row,
                exercises.get(this.rows.exerciseIdOf(row) as ExerciseId)
            )
        )
    }
}
