import type {
    Exercise,
    ExerciseId,
    LocalDate,
    MuscleGroup,
    Session,
} from '@yo/domain'

export interface MuscleShare {
    readonly group: MuscleGroup
    /** Weighted sets: primary 1.0, secondary 0.5 (spec "근육군 균형"). */
    readonly sets: number
    readonly lacking: boolean
}

/** Weighted weekly sets per muscle group, and the groups that are falling behind. */
export class MuscleBalance {
    /** A group is lacking below this share of the best-trained group. */
    constructor(private readonly lackingBelow = 0.3) {}

    week(
        weekStart: LocalDate,
        sessions: readonly Session[],
        exerciseById: (id: ExerciseId) => Exercise | undefined
    ): MuscleShare[] {
        const end = weekStart.addDays(6)
        const totals = new Map<MuscleGroup, number>()
        for (const log of sessions
            .filter((s) => s.date.isWithin(weekStart, end))
            .flatMap((s) => s.setLogs)) {
            for (const load of exerciseById(log.exerciseId)?.muscles ?? [])
                totals.set(
                    load.group,
                    (totals.get(load.group) ?? 0) + load.weight
                )
        }
        const max = Math.max(0, ...totals.values())
        return [...totals.entries()]
            .map(([group, sets]) => ({
                group,
                sets,
                lacking: sets < max * this.lackingBelow,
            }))
            .toSorted(
                (a, b) => b.sets - a.sets || a.group.localeCompare(b.group)
            )
    }
}
