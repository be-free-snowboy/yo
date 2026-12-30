import { describe, expect, it } from 'vitest'
import {
    ExerciseLibrary,
    MotionTemplate,
    SignalSpecs,
    asId,
    libraryExerciseId,
} from '../index'

describe('ExerciseLibrary', () => {
    const library = new ExerciseLibrary()

    it('is internally consistent', () => {
        expect(library.verify().ok).toBe(true)
        expect(library.all().length).toBeGreaterThanOrEqual(15)
        expect(new Set(library.all().map((e) => e.key)).size).toBe(
            library.all().length
        )
    })

    it('instantiates entries as timer exercises with variant links', () => {
        const squat = library.instantiate('squat').unwrap()
        expect(squat.id).toBe('ex.squat')
        expect(squat.kind).toBe('timer')
        expect(squat.libraryKey).toBe('squat')
        expect(squat.progression.easierVariantId).toBe(
            libraryExerciseId('sit-to-stand')
        )
        expect(squat.progression.harderVariantId).toBe(
            libraryExerciseId('reverse-lunge')
        )
        expect(squat.primaryMuscles()).toEqual(['quads', 'glutes'])
        expect(library.instantiate('nope').ok).toBe(false)
        expect(library.get('nope')).toBeUndefined()
    })

    it('ships valid starter motions for every repetition-dosed entry', () => {
        const repsWithoutStarter = library
            .all()
            .filter((e) => e.dose.type === 'reps' && !e.starter)
        expect(repsWithoutStarter).toEqual([])
        for (const entry of library.all()) {
            if (!entry.starter) continue
            expect(SignalSpecs.parse(entry.starter.signal).ok, entry.key).toBe(
                true
            )
            const tpl = MotionTemplate.create({
                id: asId(`tpl.${entry.key}`),
                exerciseId: libraryExerciseId(entry.key),
                version: 1,
                fps: 30,
                frames: new Float32Array(0),
                ...entry.starter,
            })
            expect(tpl.ok, entry.key).toBe(true)
        }
    })

    it('detects broken variant references', () => {
        const broken = new ExerciseLibrary([
            { ...library.get('plank')!, easier: 'missing' },
        ])
        expect(broken.verify().ok).toBe(false)
        const { easier: _e, harder: _h, ...plank } = library.get('plank')!
        const invalid = new ExerciseLibrary([{ ...plank, name: '' }])
        expect(invalid.verify().ok).toBe(false)
    })
})
