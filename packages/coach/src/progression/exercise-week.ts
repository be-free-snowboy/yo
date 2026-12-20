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
    /** Days the plan scheduled this goal. */
    readonly plannedDays: number
    /** Sets the plan asked for (goal sets × planned days). */
    readonly plannedSets: number
    /**
     * Sets done at the full goal dose on a normal day: the only evidence of how hard the
     * goal is. Sets from minimum sessions, readiness-adjusted days or lighter doses are
     * in `adjustedLogs` (trial #2, M4).
     */
    readonly logs: readonly SetLog[]
    readonly adjustedLogs: readonly SetLog[]
    /** Distinct days with full-dose sets of this exercise. */
    readonly trainedDays: number
    /** Hardest session RPE among sessions with this exercise. */
    readonly rpe?: number
    /** Worst pain light that applies to this exercise (per-exercise when answered). */
    readonly light?: PainLight
}

export interface WeekMetrics {
    readonly plannedSets: number
    /** Every set of the exercise, full dose or not. */
    readonly performedSets: number
    /** Sets expected on the days it was trained at full dose (goal sets × trained days). */
    readonly expectedSets: number
    /**
     * "달성률" of the goal itself: Σ min(achieved/goal, 1) over the best `expectedSets`
     * full-dose sets ÷ `expectedSets`. Days not trained are a schedule matter
     * (consistency), never a sign that the goal is too hard (trial #2, M3).
     */
    readonly completion: number
    /** Every expected set done at or above the goal. */
    readonly allMet: boolean
    /** Smallest margin above the goal over those sets (reps or seconds). */
    readonly minSurplus: number
    readonly rpe: number
    readonly rpeKnown: boolean
    readonly light: PainLight | undefined
    /** Performed volume: Σ achieved over every set. */
    readonly volume: number
    /** Share of camera-counted reps the user corrected. */
    readonly correctionRate: number
    readonly trainedDays: number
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
        const goalAmount = week.goal.amount
        const expected = week.goal.sets * week.trainedDays
        // The best `expected` sets: a bonus set below the goal never hides a met week (m6).
        const best = week.logs
            .map((l) => l.achieved)
            .toSorted((a, b) => b - a)
            .slice(0, expected)
        const ratios = best.map((a) => Math.min(a / goalAmount, 1))
        const completion =
            expected > 0 ? ratios.reduce((s, r) => s + r, 0) / expected : 0
        const all = [...week.logs, ...week.adjustedLogs]
        const camera = all.filter((log) => log.countedBy === 'camera')
        const counted = camera.reduce((s, log) => s + log.achieved, 0)
        const corrections = camera.reduce((s, log) => s + log.corrections, 0)
        return {
            plannedSets: week.plannedSets,
            performedSets: all.length,
            expectedSets: expected,
            completion,
            allMet:
                expected > 0 &&
                best.length >= expected &&
                best.every((a) => a >= goalAmount),
            minSurplus: best.length > 0 ? Math.min(...best) - goalAmount : 0,
            rpe: week.rpe ?? assumedRpe,
            rpeKnown: week.rpe !== undefined,
            light: week.light,
            volume: all.reduce((s, log) => s + log.achieved, 0),
            correctionRate: counted > 0 ? corrections / counted : 0,
            trainedDays: week.trainedDays,
        }
    },
} as const
