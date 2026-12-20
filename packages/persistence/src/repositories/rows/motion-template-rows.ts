import type { MotionTemplate } from '@yo/domain'
import { Float32Blob } from '../../codec/float32-blob'
import {
    MOTION_TEMPLATE_FIELDS,
    MotionTemplateCodec,
} from '../../records/motion-template-record'
import type { SqlRow } from '../../sql/sql-database'
import { StatementBuilder, type RowValues } from '../../sql/statements'
import { CorruptionGuard, rowIdOf } from './corruption-guard'

const COLUMNS = [
    'id',
    'exercise_id',
    'version',
    'view',
    'fps',
    'frames',
    'signal',
    'threshold_low',
    'threshold_high',
    'rest_side',
    'rep_ms_min',
    'rep_ms_max',
    'ref_range',
] as const
type Column = (typeof COLUMNS)[number]

/** `motion_templates` table ⇄ `MotionTemplate`; frames are a little-endian Float32 BLOB. */
export class MotionTemplateRows {
    readonly statements = new StatementBuilder<Column>(
        'motion_templates',
        COLUMNS,
        // Some engines bind a zero-length typed array as NULL; starter templates
        // legitimately have no frames.
        { frames: "COALESCE(?, X'')" }
    )
    private readonly guard = new CorruptionGuard('motion_templates')
    private readonly codec = new MotionTemplateCodec()

    toRow(template: MotionTemplate): RowValues<Column> {
        const f = this.codec.toFields(template)
        return {
            id: f.id,
            exercise_id: f.exerciseId,
            version: f.version,
            view: f.view,
            fps: f.fps,
            frames: Float32Blob.encode(template.frames),
            signal: JSON.stringify(f.signal),
            threshold_low: f.thresholds.low,
            threshold_high: f.thresholds.high,
            rest_side: f.restSide,
            rep_ms_min: f.repMs.min,
            rep_ms_max: f.repMs.max,
            ref_range: f.refRange,
        }
    }

    fromRow(row: SqlRow): MotionTemplate {
        const id = rowIdOf(row.id)
        const fields = this.guard.shape(id, MOTION_TEMPLATE_FIELDS, {
            id: row.id,
            exerciseId: row.exercise_id,
            version: row.version,
            view: row.view,
            fps: row.fps,
            signal: this.guard.json(id, 'signal', row.signal),
            thresholds: { low: row.threshold_low, high: row.threshold_high },
            restSide: row.rest_side,
            repMs: { min: row.rep_ms_min, max: row.rep_ms_max },
            refRange: row.ref_range,
        })
        if (!(row.frames instanceof Uint8Array))
            throw this.guard.corrupt(id, 'frames is not a BLOB')
        const frames = Float32Blob.decode(row.frames)
        if (!frames.ok) throw this.guard.corrupt(id, `frames ${frames.error}`)
        return this.guard.domain(id, this.codec.toDomain(fields, frames.value))
    }
}
