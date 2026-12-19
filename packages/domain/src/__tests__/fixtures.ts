import {
    Exercise,
    LocalDate,
    MotionTemplate,
    SetPiece,
    asId,
    type MotionCapableExercise,
    type SetPieceShape,
} from '../index'

export const day = LocalDate.of

export function timerExercise(
    overrides: Partial<Parameters<typeof Exercise.create>[0]> = {}
): Exercise {
    return Exercise.create({
        id: asId('ex-plank'),
        name: '플랭크',
        icon: 'figure.core.training',
        modality: 'isometric',
        muscles: [
            { group: 'core', weight: 1 },
            { group: 'shoulders', weight: 0.5 },
        ],
        equipment: ['mat'],
        loads: ['shoulder'],
        ...overrides,
    }).unwrap()
}

export function motionExercise(): MotionCapableExercise {
    const base = Exercise.create({
        id: asId('ex-step'),
        name: '스텝업',
        icon: 'figure.step.training',
        modality: 'aerobic',
        muscles: [{ group: 'quads', weight: 1 }],
        equipment: ['stepBox'],
        loads: ['knee'],
    }).unwrap()
    return base.withMotionTemplate(asId('tpl-step'))
}

export function template(
    overrides: Partial<Parameters<typeof MotionTemplate.create>[0]> = {}
) {
    return MotionTemplate.create({
        id: asId('tpl-step'),
        exerciseId: asId('ex-step'),
        version: 1,
        view: 'side',
        fps: 30,
        frames: new Float32Array(99 * 2),
        signal: { kind: 'height', joints: [23], side: 'avg' },
        thresholds: { low: 0.12, high: 0.28 },
        restSide: 'low',
        repMs: { min: 800, max: 6000 },
        refRange: 0.4,
        ...overrides,
    })
}

export const shape = (
    overrides: Partial<SetPieceShape> = {}
): SetPieceShape => ({
    sets: 3,
    restSec: 60,
    validFrom: day('2026-12-14'),
    source: 'user',
    ...overrides,
})

export function repsPiece(reps = 15): SetPiece {
    return SetPiece.forReps(
        asId('sp-step-1'),
        motionExercise(),
        reps,
        shape()
    ).unwrap()
}
