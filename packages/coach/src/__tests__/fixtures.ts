import {
    ExerciseLibrary,
    LocalDate,
    SetPiece,
    asId,
    type Exercise,
} from '@yo/domain'
import {
    ProgramItems,
    WorkoutProgram,
    type CountingMode,
    type ProgramItem,
} from '../session/workout-program'

export const library = new ExerciseLibrary()
export const day = LocalDate.of

export function exercise(key: string): Exercise {
    return library.instantiate(key).unwrap()
}

export function motion(key: string) {
    return exercise(key).withMotionTemplate(asId(`tpl.${key}`))
}

let n = 0
export function timeItem(
    key: string,
    seconds: number,
    sets = 2,
    restSec = 30
): ProgramItem {
    const ex = exercise(key)
    const piece = SetPiece.forTime(asId(`sp.${key}.${++n}`), ex, seconds, {
        sets,
        restSec,
        validFrom: day('2026-12-14'),
        source: 'user',
    }).unwrap()
    return ProgramItems.of(ex, piece, 'timer')
}

export function repsItem(
    key: string,
    reps: number,
    sets = 2,
    restSec = 30,
    mode: CountingMode = 'camera'
): ProgramItem {
    const ex = motion(key)
    const piece = SetPiece.forReps(asId(`sp.${key}.${++n}`), ex, reps, {
        sets,
        restSec,
        validFrom: day('2026-12-14'),
        source: 'user',
    }).unwrap()
    return ProgramItems.of(ex, piece, mode)
}

export function program(...items: ProgramItem[]): WorkoutProgram {
    return WorkoutProgram.create(items).unwrap()
}
