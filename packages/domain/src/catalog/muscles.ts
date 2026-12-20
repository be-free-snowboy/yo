import { Result } from '../shared/result'
import { ValidationError } from '../shared/errors'

export const MUSCLE_GROUPS = [
    'quads',
    'hamstrings',
    'glutes',
    'calves',
    'hipFlexors',
    'adductors',
    'core',
    'lowerBack',
    'chest',
    'upperBack',
    'shoulders',
    'biceps',
    'triceps',
] as const
export type MuscleGroup = (typeof MUSCLE_GROUPS)[number]

/** Primary movers count fully, synergists half (spec: 주동근 1.0, 보조근 0.5). */
export const MUSCLE_WEIGHT = { primary: 1, secondary: 0.5 } as const
export type MuscleWeight = (typeof MUSCLE_WEIGHT)[keyof typeof MUSCLE_WEIGHT]

export interface MuscleLoad {
    readonly group: MuscleGroup
    readonly weight: MuscleWeight
}

export const MuscleLoads = {
    parse(
        raw: readonly { group: string; weight: number }[]
    ): Result<MuscleLoad[], ValidationError> {
        const seen = new Set<string>()
        const loads: MuscleLoad[] = []
        for (const item of raw) {
            if (!(MUSCLE_GROUPS as readonly string[]).includes(item.group)) {
                return Result.err(
                    new ValidationError(
                        'muscle.group',
                        `Unknown muscle group "${item.group}"`
                    )
                )
            }
            if (
                item.weight !== MUSCLE_WEIGHT.primary &&
                item.weight !== MUSCLE_WEIGHT.secondary
            ) {
                return Result.err(
                    new ValidationError(
                        'muscle.weight',
                        `Muscle weight must be 1 or 0.5`
                    )
                )
            }
            if (seen.has(item.group)) {
                return Result.err(
                    new ValidationError(
                        'muscle.duplicate',
                        `Duplicate muscle group "${item.group}"`
                    )
                )
            }
            seen.add(item.group)
            loads.push(
                Object.freeze({
                    group: item.group as MuscleGroup,
                    weight: item.weight as MuscleWeight,
                })
            )
        }
        if (!loads.some((l) => l.weight === MUSCLE_WEIGHT.primary)) {
            return Result.err(
                new ValidationError(
                    'muscle.primary_required',
                    'At least one primary muscle group is required'
                )
            )
        }
        return Result.ok(loads)
    },
} as const
