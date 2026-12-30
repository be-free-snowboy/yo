import type { Exercise, SetPiece } from '@yo/domain'
import { SET_PIECE_DATA, SetPieceCodec } from '../../records/set-piece-record'
import type { SqlRow, SqlValue } from '../../sql/sql-database'
import { CorruptionGuard, nullable, rowIdOf } from './corruption-guard'

/**
 * `set_pieces` table ⇄ `SetPiece`. Rows are immutable goal versions; `revision` is the
 * domain's per-exercise version number, which orders versions sharing a `valid_from`
 * (the higher one supersedes, as in `GoalHistory`).
 */
export class SetPieceRows {
    /** Inserts a new version; a duplicate id is ignored (checked by the caller). */
    static readonly INSERT = `INSERT INTO set_pieces
        (id, exercise_id, sets, target_type, target_amount, rest_sec, valid_from, source, reason, revision, supersedes)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT (id) DO NOTHING`

    private readonly guard = new CorruptionGuard('set_pieces')
    private readonly codec = new SetPieceCodec()

    insertParams(piece: SetPiece): SqlValue[] {
        const data = this.codec.toData(piece)
        return [
            data.id,
            data.exerciseId,
            data.sets,
            data.target.type,
            data.target.type === 'reps'
                ? data.target.reps
                : data.target.seconds,
            data.restSec,
            data.validFrom,
            data.source,
            data.reason ?? null,
            data.revision,
            data.supersedes ?? null,
        ]
    }

    /** Canonical text of a version's content, for immutability checks. */
    fingerprint(piece: SetPiece): string {
        return JSON.stringify(this.codec.toData(piece))
    }

    exerciseIdOf(row: SqlRow): string {
        if (typeof row.exercise_id !== 'string')
            throw this.guard.corrupt(rowIdOf(row.id), 'exercise_id missing')
        return row.exercise_id
    }

    fromRow(row: SqlRow, exercise: Exercise | undefined): SetPiece {
        const id = rowIdOf(row.id)
        if (exercise === undefined)
            throw this.guard.corrupt(id, 'its exercise does not exist')
        const amountKey = row.target_type === 'reps' ? 'reps' : 'seconds'
        const data = this.guard.shape(id, SET_PIECE_DATA, {
            id: row.id,
            exerciseId: row.exercise_id,
            sets: row.sets,
            target: { type: row.target_type, [amountKey]: row.target_amount },
            restSec: row.rest_sec,
            validFrom: row.valid_from,
            source: row.source,
            reason: nullable(row.reason),
            revision: row.revision,
            supersedes: nullable(row.supersedes),
        })
        return this.guard.domain(id, this.codec.toDomain(data, exercise))
    }
}
