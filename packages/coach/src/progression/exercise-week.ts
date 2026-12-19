import type {
    Exercise,
    LocalDate,
    PainLight,
    SetLog,
    SetPiece,
} from '@yo/domain'

/** What happened to one exercise in one plan week: the input of every rule. */
export interface ExerciseWeek {
    readonly weekStart: LocalDate
    readonly exercise: Exercise
    /** The goal in effect that week. */
    readonly goal: SetPiece
    /** Sets the plan asked for (goal sets × planned days). */
    readonly plannedSets: number
    readonly logs: readonly SetLog[]
    /** Hardest session RPE among sessions with this exercise. */
    readonly rpe?: number
    /** Worst pain light among sessions with this exercise. */
    readonly light?: PainLight
}

export interface WeekMetrics {
    readonly plannedSets: number
    readonly performedSets: number
    /**
     * "달성률": Σ min(achieved/target, 1) over the planned sets (missing sets count 0),
     * divided by planned sets.
     */
    readonly completion: number
    /** Every planned set performed and each at or above target. */
    readonly allMet: boolean
    /** Smallest margin above target over performed sets (reps or seconds). */
    readonly minSurplus: number
    readonly rpe: number
    readonly rpeKnown: boolean
    readonly light: PainLight | undefined
    /** Performed volume: Σ achieved. */
    readonly volume: number
    /** Share of camera-counted reps the user corrected. */
    readonly correctionRate: number
}

const LIGHT_ORDER: Record<PainLight, number> = { green: 0, yellow: 1, red: 2 }

export const PainLights = {
    worst(lights: Iterable<PainLight | undefined>): PainLight | undefined {
        let worst: PainLight | undefined
        for (const light of lights) {
            if (light && (!worst || LIGHT_ORDER[light] > LIGHT_ORDER[worst]))
                worst = light
        }
        return worst
    },
} as const

export const WeekMetrics = {
    of(week: ExerciseWeek, assumedRpe: number): WeekMetrics {
        const planned = week.plannedSets
        const ratios = week.logs.map((log) =>
            log.target > 0 ? Math.min(log.achieved / log.target, 1) : 1
        )
        // Extra sets beyond the plan never lift completion above what the plan asked for.
        const best = ratios
            .toSorted((a, b) => b - a)
            .slice(0, Math.max(planned, 0))
        const completion =
            planned > 0
                ? best.reduce((s, r) => s + r, 0) / planned
                : week.logs.length > 0
                  ? 1
                  : 0
        const surplus = week.logs.map((log) => log.achieved - log.target)
        const camera = week.logs.filter((log) => log.countedBy === 'camera')
        const counted = camera.reduce((s, log) => s + log.achieved, 0)
        const corrections = camera.reduce((s, log) => s + log.corrections, 0)
        return {
            plannedSets: planned,
            performedSets: week.logs.length,
            completion,
            allMet:
                week.logs.length >= planned &&
                planned > 0 &&
                surplus.every((s) => s >= 0),
            minSurplus: surplus.length > 0 ? Math.min(...surplus) : 0,
            rpe: week.rpe ?? assumedRpe,
            rpeKnown: week.rpe !== undefined,
            light: week.light,
            volume: week.logs.reduce((s, log) => s + log.achieved, 0),
            correctionRate: counted > 0 ? corrections / counted : 0,
        }
    },
} as const
