import {
    Result,
    ValidationError,
    Targets,
    type Exercise,
    type SetPiece,
    type Target,
} from '@yo/domain'

/**
 * How a set is counted: `camera` (reps by pose), `manual` (reps by +/− or taps —
 * e.g. camera unavailable) or `timer` (time targets on the circular timer).
 */
export type CountingMode = 'camera' | 'manual' | 'timer'

/**
 * What is actually done today. Usually equal to the goal (`setPiece`); readiness
 * adjustments and the minimum session change the dose for this workout only — the goal
 * version itself is never rewritten, and logs keep pointing at it.
 */
export interface Dose {
    readonly sets: number
    readonly target: Target
    readonly restSec: number
}

export interface ProgramItem {
    readonly exercise: Exercise
    readonly setPiece: SetPiece
    readonly mode: CountingMode
    readonly dose: Dose
    /** Why today's dose differs from the goal, if it does. */
    readonly adjustment?: string
}

export const ProgramItems = {
    /** An item that trains the goal as written. */
    of(
        exercise: Exercise,
        setPiece: SetPiece,
        mode: CountingMode
    ): ProgramItem {
        return {
            exercise,
            setPiece,
            mode,
            dose: {
                sets: setPiece.sets,
                target: setPiece.target,
                restSec: setPiece.restSec,
            },
        }
    },
    amount(item: ProgramItem): number {
        return Targets.amount(item.dose.target)
    },
} as const

/** Average seconds per repetition used for duration estimates (minimum session). */
export const ESTIMATED_SECONDS_PER_REP = 2.5

/**
 * The ordered list of exercises (with the goals in effect today) for one workout.
 * Validates that every goal can actually be trained with its exercise and mode.
 */
export class WorkoutProgram {
    private constructor(readonly items: readonly ProgramItem[]) {
        Object.freeze(this)
    }

    static create(
        items: readonly ProgramItem[]
    ): Result<WorkoutProgram, ValidationError> {
        if (items.length === 0)
            return Result.err(
                new ValidationError(
                    'program.empty',
                    'A workout needs at least one exercise'
                )
            )
        for (const [i, item] of items.entries()) {
            const where = { index: i, exercise: item.exercise.id }
            if (!item.setPiece.isCompatibleWith(item.exercise)) {
                return Result.err(
                    new ValidationError(
                        'program.incompatible_goal',
                        'Goal cannot be trained with this exercise',
                        where
                    )
                )
            }
            if (item.dose.target.type !== item.setPiece.target.type) {
                return Result.err(
                    new ValidationError(
                        'program.dose',
                        "Today's dose must keep the goal's target type",
                        where
                    )
                )
            }
            const doseAmount = Targets.amount(item.dose.target)
            if (
                !Number.isInteger(item.dose.sets) ||
                item.dose.sets < 1 ||
                !Number.isInteger(doseAmount) ||
                doseAmount < 1 ||
                !(item.dose.restSec >= 0)
            ) {
                return Result.err(
                    new ValidationError('program.dose', 'Invalid dose', where)
                )
            }
            const reps = item.setPiece.target.type === 'reps'
            if (item.mode === 'timer' && reps) {
                return Result.err(
                    new ValidationError(
                        'program.mode',
                        'Repetition goals are counted by camera or by hand',
                        where
                    )
                )
            }
            if (item.mode !== 'timer' && !reps) {
                return Result.err(
                    new ValidationError(
                        'program.mode',
                        'Time goals run on the timer',
                        where
                    )
                )
            }
            if (item.mode === 'camera' && !item.exercise.isMotionCapable()) {
                return Result.err(
                    new ValidationError(
                        'program.mode',
                        'Camera counting needs a motion template',
                        where
                    )
                )
            }
        }
        return Result.ok(new WorkoutProgram(Object.freeze([...items])))
    }

    /** Camera when possible, otherwise manual for reps and timer for time goals. */
    static modeFor(
        setPiece: SetPiece,
        exercise: Exercise,
        cameraAvailable: boolean
    ): CountingMode {
        if (setPiece.target.type === 'time') return 'timer'
        return cameraAvailable && exercise.isMotionCapable()
            ? 'camera'
            : 'manual'
    }

    item(index: number): ProgramItem | undefined {
        return this.items[index]
    }

    get totalSets(): number {
        return this.items.reduce((n, item) => n + item.dose.sets, 0)
    }

    /** Planned work seconds (reps estimated at `ESTIMATED_SECONDS_PER_REP`). */
    estimatedWorkSeconds(): number {
        return this.items.reduce(
            (sum, { dose }) =>
                sum + dose.sets * WorkoutProgram.setSeconds(dose),
            0
        )
    }

    /** Work + rests between sets and exercises. */
    estimatedTotalSeconds(): number {
        return WorkoutProgram.estimateTotalSeconds(this.items)
    }

    static estimateTotalSeconds(items: readonly ProgramItem[]): number {
        let total = 0
        items.forEach(({ dose }, i) => {
            total += dose.sets * WorkoutProgram.setSeconds(dose)
            const restsInside = dose.sets - 1
            const restAfter = i < items.length - 1 ? 1 : 0
            total += (restsInside + restAfter) * dose.restSec
        })
        return total
    }

    static setSeconds(dose: Pick<Dose, 'target'>): number {
        const amount = Targets.amount(dose.target)
        return dose.target.type === 'time'
            ? amount
            : amount * ESTIMATED_SECONDS_PER_REP
    }
}
