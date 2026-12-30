import { Exercise, parseId, Result, type ValidationError } from '@yo/domain'
import { D, type Infer } from '../codec/decoder'
import { optionalId, present } from './ids'
import { EXERCISE_KINDS, MODALITIES } from './enums'

export const EXERCISE_DATA = D.object({
    id: D.string(),
    name: D.string(),
    icon: D.string(),
    kind: D.oneOf(EXERCISE_KINDS),
    modality: D.oneOf(MODALITIES),
    muscles: D.array(D.object({ group: D.string(), weight: D.number() })),
    equipment: D.array(D.string()),
    loads: D.array(D.string()),
    progression: D.object({
        repFloor: D.integer(),
        repCap: D.integer(),
        timeCapSec: D.integer(),
        maxSets: D.integer(),
        easierVariantId: D.string().optional(),
        harderVariantId: D.string().optional(),
    }),
    motionTemplateId: D.string().optional(),
    libraryKey: D.string().optional(),
})

/** Plain, JSON-safe form of an `Exercise` (backup format v1 field set). */
export type ExerciseData = Infer<typeof EXERCISE_DATA>

/** `Exercise` ⇄ `ExerciseData`; rehydration goes through `Exercise.create`. */
export class ExerciseCodec {
    toData(exercise: Exercise): ExerciseData {
        const p = exercise.progression
        return {
            id: exercise.id,
            name: exercise.name,
            icon: exercise.icon,
            kind: exercise.kind,
            modality: exercise.modality,
            muscles: exercise.muscles.map((m) => ({
                group: m.group,
                weight: m.weight,
            })),
            equipment: [...exercise.equipment],
            loads: [...exercise.loads],
            progression: {
                repFloor: p.repFloor,
                repCap: p.repCap,
                timeCapSec: p.timeCapSec,
                maxSets: p.maxSets,
                ...(p.easierVariantId !== undefined
                    ? { easierVariantId: p.easierVariantId }
                    : {}),
                ...(p.harderVariantId !== undefined
                    ? { harderVariantId: p.harderVariantId }
                    : {}),
            },
            ...(exercise.motionTemplateId !== undefined
                ? { motionTemplateId: exercise.motionTemplateId }
                : {}),
            ...(exercise.libraryKey !== undefined
                ? { libraryKey: exercise.libraryKey }
                : {}),
        }
    }

    toDomain(data: ExerciseData): Result<Exercise, ValidationError> {
        const id = parseId<'Exercise'>(data.id)
        if (!id.ok) return Result.err(id.error)
        const { easierVariantId, harderVariantId, ...limits } = data.progression
        const easier = optionalId<'Exercise'>(easierVariantId)
        if (!easier.ok) return Result.err(easier.error)
        const harder = optionalId<'Exercise'>(harderVariantId)
        if (!harder.ok) return Result.err(harder.error)
        const templateId = optionalId<'MotionTemplate'>(data.motionTemplateId)
        if (!templateId.ok) return Result.err(templateId.error)
        return Exercise.create({
            id: id.value,
            name: data.name,
            icon: data.icon,
            kind: data.kind,
            modality: data.modality,
            muscles: data.muscles,
            equipment: data.equipment,
            loads: data.loads,
            progression: {
                ...limits,
                ...present('easierVariantId', easier.value),
                ...present('harderVariantId', harder.value),
            },
            ...present('motionTemplateId', templateId.value),
            ...present('libraryKey', data.libraryKey),
        })
    }
}
