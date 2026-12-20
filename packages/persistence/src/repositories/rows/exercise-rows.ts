import type { Exercise } from '@yo/domain'
import { EXERCISE_DATA, ExerciseCodec } from '../../records/exercise-record'
import type { SqlRow } from '../../sql/sql-database'
import { StatementBuilder, type RowValues } from '../../sql/statements'
import { CorruptionGuard, flag, nullable, rowIdOf } from './corruption-guard'

const COLUMNS = [
    'id',
    'name',
    'icon',
    'kind',
    'modality',
    'muscles',
    'equipment',
    'loads',
    'progression',
    'motion_template_id',
    'library_key',
    'archived',
] as const
type Column = (typeof COLUMNS)[number]

/** `exercises` table ⇄ `Exercise`. */
export class ExerciseRows {
    readonly statements = new StatementBuilder<Column>('exercises', COLUMNS)
    private readonly guard = new CorruptionGuard('exercises')
    private readonly codec = new ExerciseCodec()

    toRow(exercise: Exercise, archived = false): RowValues<Column> {
        const data = this.codec.toData(exercise)
        return {
            id: data.id,
            name: data.name,
            icon: data.icon,
            kind: data.kind,
            modality: data.modality,
            muscles: JSON.stringify(data.muscles),
            equipment: JSON.stringify(data.equipment),
            loads: JSON.stringify(data.loads),
            progression: JSON.stringify(data.progression),
            motion_template_id: data.motionTemplateId ?? null,
            library_key: data.libraryKey ?? null,
            archived: archived ? 1 : 0,
        }
    }

    fromRow(row: SqlRow): Exercise {
        const id = rowIdOf(row.id)
        const data = this.guard.shape(id, EXERCISE_DATA, {
            id: row.id,
            name: row.name,
            icon: row.icon,
            kind: row.kind,
            modality: row.modality,
            muscles: this.guard.json(id, 'muscles', row.muscles),
            equipment: this.guard.json(id, 'equipment', row.equipment),
            loads: this.guard.json(id, 'loads', row.loads),
            progression: this.guard.json(id, 'progression', row.progression),
            motionTemplateId: nullable(row.motion_template_id),
            libraryKey: nullable(row.library_key),
        })
        return this.guard.domain(id, this.codec.toDomain(data))
    }

    isArchived(row: SqlRow): boolean {
        const archived = flag(row.archived)
        if (typeof archived !== 'boolean')
            throw this.guard.corrupt(rowIdOf(row.id), 'archived is not 0/1')
        return archived
    }
}
