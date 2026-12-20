import { Result } from '../shared/result'
import { ValidationError } from '../shared/errors'
import type { ExerciseId, TemplateId } from '../shared/ids'
import {
    MuscleLoads,
    MUSCLE_WEIGHT,
    type MuscleGroup,
    type MuscleLoad,
} from './muscles'
import {
    isBodyArea,
    isEquipment,
    type BodyArea,
    type Equipment,
} from './equipment'

/** `motion` exercises are counted by the camera; `timer` ones run on the circular timer. */
export type ExerciseKind = 'motion' | 'timer'
/** Drives progression increments (aerobic work is capped at +10 %/week). */
export type Modality = 'strength' | 'aerobic' | 'isometric' | 'mobility'

/** Bounds the weekly rules respect when they raise this exercise's targets. */
export interface ProgressionLimits {
    /** Reps an increase resets to when moving to a harder variant (double progression). */
    readonly repFloor: number
    /** Reps at which the next increase adds a set or switches variant instead. */
    readonly repCap: number
    /** Seconds at which a timed exercise stops growing and adds a set or switches. */
    readonly timeCapSec: number
    readonly maxSets: number
    readonly easierVariantId?: ExerciseId
    readonly harderVariantId?: ExerciseId
}

export interface ExerciseProps {
    readonly id: ExerciseId
    readonly name: string
    readonly icon: string
    readonly kind: ExerciseKind
    readonly modality: Modality
    readonly muscles: readonly MuscleLoad[]
    readonly equipment: readonly Equipment[]
    readonly loads: readonly BodyArea[]
    readonly progression: ProgressionLimits
    readonly motionTemplateId?: TemplateId
    /** Id in the built-in library when the exercise was created from it. */
    readonly libraryKey?: string
}

export interface ExerciseInput {
    readonly id: ExerciseId
    readonly name: string
    readonly icon: string
    readonly kind?: ExerciseKind
    readonly modality: Modality
    readonly muscles: readonly { group: string; weight: number }[]
    readonly equipment?: readonly string[]
    readonly loads?: readonly string[]
    readonly progression?: Partial<ProgressionLimits>
    readonly motionTemplateId?: TemplateId
    readonly libraryKey?: string
}

export const DEFAULT_PROGRESSION: ProgressionLimits = Object.freeze({
    repFloor: 8,
    repCap: 15,
    timeCapSec: 120,
    maxSets: 5,
})

const NAME_MAX = 40

/** An exercise whose repetitions can be counted: it has a motion template. */
export type MotionCapableExercise = Exercise & {
    readonly kind: 'motion'
    readonly motionTemplateId: TemplateId
}

/**
 * A movement the user trains. Invariant: `kind === 'motion'` exactly when a motion
 * template is attached — which is what allows repetition targets (Yo invariant 3).
 */
export class Exercise implements ExerciseProps {
    declare readonly id: ExerciseId
    declare readonly name: string
    declare readonly icon: string
    declare readonly kind: ExerciseKind
    declare readonly modality: Modality
    declare readonly muscles: readonly MuscleLoad[]
    declare readonly equipment: readonly Equipment[]
    declare readonly loads: readonly BodyArea[]
    declare readonly progression: ProgressionLimits
    declare readonly motionTemplateId?: TemplateId
    declare readonly libraryKey?: string

    private constructor(props: ExerciseProps) {
        Object.assign(this, props)
        Object.freeze(this)
    }

    static create(input: ExerciseInput): Result<Exercise, ValidationError> {
        const name = input.name.trim()
        if (name.length === 0 || name.length > NAME_MAX) {
            return Result.err(
                new ValidationError(
                    'exercise.name',
                    `Exercise name must be 1–${NAME_MAX} characters`
                )
            )
        }
        if (input.icon.trim().length === 0) {
            return Result.err(
                new ValidationError(
                    'exercise.icon',
                    'Exercise icon is required'
                )
            )
        }
        if (
            !['strength', 'aerobic', 'isometric', 'mobility'].includes(
                input.modality
            )
        ) {
            return Result.err(
                new ValidationError(
                    'exercise.modality',
                    `Unknown modality "${input.modality}"`
                )
            )
        }
        if (
            input.kind !== undefined &&
            input.kind !== 'motion' &&
            input.kind !== 'timer'
        ) {
            return Result.err(
                new ValidationError(
                    'exercise.kind',
                    `Unknown kind "${input.kind}"`
                )
            )
        }
        const muscles = MuscleLoads.parse(input.muscles)
        if (!muscles.ok) return Result.err(muscles.error)
        const equipment = input.equipment ?? []
        const unknownEquipment = equipment.find((e) => !isEquipment(e))
        if (unknownEquipment !== undefined) {
            return Result.err(
                new ValidationError(
                    'exercise.equipment',
                    `Unknown equipment "${unknownEquipment}"`
                )
            )
        }
        const loads = input.loads ?? []
        const unknownArea = loads.find((a) => !isBodyArea(a))
        if (unknownArea !== undefined) {
            return Result.err(
                new ValidationError(
                    'exercise.loads',
                    `Unknown body area "${unknownArea}"`
                )
            )
        }
        const progression = {
            ...DEFAULT_PROGRESSION,
            ...stripUndefined(input.progression ?? {}),
        }
        const limits = validateLimits(progression, input.id)
        if (!limits.ok) return Result.err(limits.error)

        const kind: ExerciseKind =
            input.kind ?? (input.motionTemplateId ? 'motion' : 'timer')
        if ((kind === 'motion') !== (input.motionTemplateId !== undefined)) {
            return Result.err(
                new ValidationError(
                    'exercise.kind_template',
                    'A motion exercise needs a motion template, a timer exercise must not have one'
                )
            )
        }
        return Result.ok(
            new Exercise({
                id: input.id,
                name,
                icon: input.icon,
                kind,
                modality: input.modality,
                muscles: Object.freeze(muscles.value),
                equipment: Object.freeze([
                    ...new Set(equipment),
                ] as Equipment[]),
                loads: Object.freeze([...new Set(loads)] as BodyArea[]),
                progression: Object.freeze(limits.value),
                ...(input.motionTemplateId
                    ? { motionTemplateId: input.motionTemplateId }
                    : {}),
                ...(input.libraryKey ? { libraryKey: input.libraryKey } : {}),
            })
        )
    }

    isMotionCapable(): this is MotionCapableExercise {
        return this.kind === 'motion' && this.motionTemplateId !== undefined
    }

    /** Attaching a template turns the exercise into a camera-counted one. */
    withMotionTemplate(templateId: TemplateId): MotionCapableExercise {
        return new Exercise({
            ...this.props(),
            kind: 'motion',
            motionTemplateId: templateId,
        }) as MotionCapableExercise
    }

    /** Removes the template; repetition goals must then be converted by the caller. */
    withoutMotionTemplate(): Exercise {
        const { motionTemplateId: _removed, ...rest } = this.props()
        return new Exercise({ ...rest, kind: 'timer' })
    }

    rename(name: string, icon = this.icon): Result<Exercise, ValidationError> {
        return Exercise.create({ ...this.toInput(), name, icon })
    }

    primaryMuscles(): MuscleGroup[] {
        return this.muscles
            .filter((m) => m.weight === MUSCLE_WEIGHT.primary)
            .map((m) => m.group)
    }

    weightFor(group: MuscleGroup): number {
        return this.muscles.find((m) => m.group === group)?.weight ?? 0
    }

    /** True when the exercise loads any of the given sore areas. */
    isContraindicatedFor(soreAreas: Iterable<BodyArea>): boolean {
        const sore = new Set(soreAreas)
        return this.loads.some((area) => sore.has(area))
    }

    /** True when every piece of equipment it needs is available. */
    isDoableWith(available: Iterable<Equipment>): boolean {
        const have = new Set(available)
        return this.equipment.every((item) => have.has(item))
    }

    toInput(): ExerciseInput {
        return { ...this.props(), muscles: this.muscles.map((m) => ({ ...m })) }
    }

    private props(): ExerciseProps {
        return {
            id: this.id,
            name: this.name,
            icon: this.icon,
            kind: this.kind,
            modality: this.modality,
            muscles: this.muscles,
            equipment: this.equipment,
            loads: this.loads,
            progression: this.progression,
            ...(this.motionTemplateId
                ? { motionTemplateId: this.motionTemplateId }
                : {}),
            ...(this.libraryKey ? { libraryKey: this.libraryKey } : {}),
        }
    }
}

function validateLimits(
    limits: ProgressionLimits,
    id: ExerciseId
): Result<ProgressionLimits, ValidationError> {
    const ints = [
        limits.repFloor,
        limits.repCap,
        limits.timeCapSec,
        limits.maxSets,
    ]
    if (!ints.every((n) => Number.isInteger(n) && n > 0)) {
        return Result.err(
            new ValidationError(
                'exercise.progression',
                'Progression limits must be positive integers'
            )
        )
    }
    if (limits.repFloor >= limits.repCap) {
        return Result.err(
            new ValidationError(
                'exercise.progression',
                'repFloor must be below repCap'
            )
        )
    }
    if (limits.maxSets > 10) {
        return Result.err(
            new ValidationError(
                'exercise.progression',
                'maxSets cannot exceed 10'
            )
        )
    }
    if (limits.easierVariantId === id || limits.harderVariantId === id) {
        return Result.err(
            new ValidationError(
                'exercise.progression',
                'An exercise cannot be its own variant'
            )
        )
    }
    return Result.ok(limits)
}

function stripUndefined<T extends object>(value: T): Partial<T> {
    return Object.fromEntries(
        Object.entries(value).filter(([, v]) => v !== undefined)
    ) as Partial<T>
}
