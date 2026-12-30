import {
    MotionTemplate,
    parseId,
    Result,
    SignalSpecs,
    type ValidationError,
} from '@yo/domain'
import { D, type Infer } from '../codec/decoder'
import { CAMERA_VIEWS, REST_SIDES } from './enums'

/**
 * Every `MotionTemplate` field except the frames, whose encoding differs by medium
 * (BLOB in the database, base64 in a backup).
 */
export const MOTION_TEMPLATE_FIELDS = D.object({
    id: D.string(),
    exerciseId: D.string(),
    version: D.integer(),
    view: D.oneOf(CAMERA_VIEWS),
    fps: D.number(),
    signal: D.object({
        kind: D.string(),
        joints: D.array(D.integer()),
        side: D.string(),
    }),
    thresholds: D.object({ low: D.number(), high: D.number() }),
    restSide: D.oneOf(REST_SIDES),
    repMs: D.object({ min: D.number(), max: D.number() }),
    refRange: D.number(),
})

export type MotionTemplateFields = Infer<typeof MOTION_TEMPLATE_FIELDS>

/** `MotionTemplate` ⇄ fields + frames; rehydration goes through `MotionTemplate.create`. */
export class MotionTemplateCodec {
    toFields(template: MotionTemplate): MotionTemplateFields {
        return {
            id: template.id,
            exerciseId: template.exerciseId,
            version: template.version,
            view: template.view,
            fps: template.fps,
            signal: {
                kind: template.signal.kind,
                joints: [...template.signal.joints],
                side: template.signal.side,
            },
            thresholds: {
                low: template.thresholds.low,
                high: template.thresholds.high,
            },
            restSide: template.restSide,
            repMs: { min: template.repMs.min, max: template.repMs.max },
            refRange: template.refRange,
        }
    }

    toDomain(
        fields: MotionTemplateFields,
        frames: Float32Array
    ): Result<MotionTemplate, ValidationError> {
        const id = parseId<'MotionTemplate'>(fields.id)
        if (!id.ok) return Result.err(id.error)
        const exerciseId = parseId<'Exercise'>(fields.exerciseId)
        if (!exerciseId.ok) return Result.err(exerciseId.error)
        const signal = SignalSpecs.parse(fields.signal)
        if (!signal.ok) return Result.err(signal.error)
        return MotionTemplate.create({
            ...fields,
            id: id.value,
            exerciseId: exerciseId.value,
            signal: signal.value,
            frames,
        })
    }
}
