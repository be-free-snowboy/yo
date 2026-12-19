import { describe, expect, it } from 'vitest'
import { PersistenceCorruptionError } from '../errors'
import { ExerciseRows } from '../repositories/rows/exercise-rows'
import { MotionTemplateRows } from '../repositories/rows/motion-template-rows'
import { SetPieceRows } from '../repositories/rows/set-piece-rows'
import { template, timerExercise } from './fixtures'

/** Rows a driver could hand back that STRICT tables normally rule out. */
describe('row mappers reject malformed driver rows', () => {
    it('a JSON column that is not text', () => {
        const rows = new ExerciseRows()
        const row = { ...rows.toRow(timerExercise()), muscles: 7 }
        expect(() => rows.fromRow(row)).toThrow(/muscles is not JSON text/)
    })

    it('frames that are not a BLOB', () => {
        const rows = new MotionTemplateRows()
        const row = { ...rows.toRow(template()), frames: 'AAAA' }
        expect(() => rows.fromRow(row)).toThrow(/frames is not a BLOB/)
    })

    it('a set piece row without an exercise id, or without an id at all', () => {
        const rows = new SetPieceRows()
        let error: unknown
        try {
            rows.exerciseIdOf({ id: null })
        } catch (e) {
            error = e
        }
        expect(error).toBeInstanceOf(PersistenceCorruptionError)
        expect(error).toMatchObject({ table: 'set_pieces', rowId: '?' })
    })
})
