import type { Exercise, ExerciseId } from '@yo/domain'
import type { ProgressionPolicy } from './policy'
import { median, theilSen } from './theil-sen'

/** A week counts as part of the flat stretch when within 5 % of its median. */
const LEVEL_TOLERANCE = 0.05

export interface PlateauFlag {
    readonly exerciseId: ExerciseId
    readonly weeks: number
    /** Volume change per week from the robust trend. */
    readonly slope: number
    readonly suggestion: 'variant' | 'timer'
    readonly reason: string
}

/**
 * Flags exercises whose weekly volume has been flat for `plateauWeeks` or more (spec
 * "정체"), and suggests a variant or a change of counting mode. Weeks without any
 * training break the run: a skipped week is not a plateau.
 */
export class PlateauDetector {
    constructor(
        private readonly policy: Pick<
            ProgressionPolicy,
            'plateauWeeks' | 'plateauSlopeShare'
        >
    ) {}

    /** `volumes` are weekly performed volumes, oldest first, ending with the reviewed week. */
    detect(
        exercise: Exercise,
        volumes: readonly number[],
        hasHarderVariant: boolean
    ): PlateauFlag | undefined {
        let run = 0
        for (
            let i = volumes.length - 1;
            i >= 0 && (volumes[i] as number) > 0;
            i--
        )
            run++
        const needed = this.policy.plateauWeeks + 1
        if (run < needed) return undefined
        // The longest trailing window that is flat and starts at the same level (so a
        // jump into the flat stretch is not counted as part of it).
        let found: { weeks: number; slope: number } | undefined
        for (let size = run; size >= needed && !found; size--) {
            const recent = volumes.slice(-size)
            const line = theilSen(recent.map((y, x) => ({ x, y })))
            const level = median(recent)
            const flat =
                line !== undefined &&
                Math.abs(line.slope) <= level * this.policy.plateauSlopeShare
            const sameStart =
                Math.abs((recent[0] as number) - level) <=
                level * LEVEL_TOLERANCE
            if (flat && sameStart)
                found = { weeks: size - 1, slope: line.slope }
        }
        if (!found) return undefined
        const { weeks } = found
        const timer = !hasHarderVariant && exercise.isMotionCapable()
        return Object.freeze({
            exerciseId: exercise.id,
            weeks,
            slope: found.slope,
            suggestion: timer ? 'timer' : 'variant',
            reason: timer
                ? `${exercise.name}: ${weeks}주째 제자리예요. 시간 목표로 바꿔 보는 건 어때요?`
                : `${exercise.name}: ${weeks}주째 제자리예요. 변형 운동을 해 보는 건 어때요?`,
        })
    }
}
