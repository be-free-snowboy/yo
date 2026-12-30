import {
    LocalDate,
    parseId,
    Result,
    SetPiece,
    type Exercise,
    type Target,
    type ValidationError,
} from '@yo/domain'
import { D, type Infer } from '../codec/decoder'
import { GOAL_SOURCES } from './enums'
import { present } from './ids'

const TARGET = D.union<Target>(
    D.object({ type: D.oneOf(['time']), seconds: D.integer() }),
    D.object({ type: D.oneOf(['reps']), reps: D.integer() })
)

export const SET_PIECE_DATA = D.object({
    id: D.string(),
    exerciseId: D.string(),
    sets: D.integer(),
    target: TARGET,
    restSec: D.integer(),
    validFrom: D.string(),
    source: D.oneOf(GOAL_SOURCES),
    reason: D.string().optional(),
    revision: D.integer(),
    supersedes: D.string().optional(),
})

/** Plain, JSON-safe form of one goal version. */
export type SetPieceData = Infer<typeof SET_PIECE_DATA>

/**
 * `SetPiece` ⇄ `SetPieceData`; rehydration goes through `SetPiece.restore`, which
 * records historical versions as they were (invariant 4) and checks ownership.
 */
export class SetPieceCodec {
    toData(piece: SetPiece): SetPieceData {
        return {
            id: piece.id,
            exerciseId: piece.exerciseId,
            sets: piece.sets,
            target:
                piece.target.type === 'reps'
                    ? { type: 'reps', reps: piece.target.reps }
                    : { type: 'time', seconds: piece.target.seconds },
            restSec: piece.restSec,
            validFrom: piece.validFrom.toString(),
            source: piece.source,
            ...present('reason', piece.reason),
            revision: piece.revision,
            ...present('supersedes', piece.supersedes),
        }
    }

    toDomain(
        data: SetPieceData,
        exercise: Exercise
    ): Result<SetPiece, ValidationError> {
        const id = parseId<'SetPiece'>(data.id)
        if (!id.ok) return Result.err(id.error)
        const exerciseId = parseId<'Exercise'>(data.exerciseId)
        if (!exerciseId.ok) return Result.err(exerciseId.error)
        const validFrom = LocalDate.parse(data.validFrom)
        if (!validFrom.ok) return Result.err(validFrom.error)
        const supersedes =
            data.supersedes === undefined
                ? undefined
                : parseId<'SetPiece'>(data.supersedes)
        if (supersedes !== undefined && !supersedes.ok)
            return Result.err(supersedes.error)
        return SetPiece.restore(
            {
                id: id.value,
                exerciseId: exerciseId.value,
                sets: data.sets,
                target: data.target,
                restSec: data.restSec,
                validFrom: validFrom.value,
                source: data.source,
                ...present('reason', data.reason),
                revision: data.revision,
                ...present('supersedes', supersedes?.value),
            },
            exercise
        )
    }
}
