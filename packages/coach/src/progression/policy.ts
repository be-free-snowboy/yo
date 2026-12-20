/**
 * Every threshold of the weekly progression rules in one value (spec "모두 설정에서 바꿀
 * 수 있는 값"). Defaults follow the spec's rule table and ACSM guidance; the deload share
 * and the 10 % aerobic cap are field practice (marked as estimates in the spec).
 */
export interface ProgressionPolicy {
    /** Completion below this is "under target" (spec: 80 %). */
    readonly holdBelow: number
    /** Plan-level adherence below this blocks increases (spec: 60 %). */
    readonly consistencyMin: number
    /** RPE at or above this holds the goal (spec: RPE 9). */
    readonly hardRpe: number
    /** Increases need RPE at or below this (spec: RPE 8). */
    readonly easyRpe: number
    /** RPE assumed when the user skipped the question. */
    readonly assumedRpe: number
    /** Consecutive increase weeks before a recovery week (spec: 3). */
    readonly increaseWeeksBeforeDeload: number
    /** Volume kept in a recovery week (spec: −30…40 % → 0.65). */
    readonly deloadKeep: number
    /** Reduction after two under-target weeks (spec: −10 %). */
    readonly underperformCut: number
    /** Timed goals grow 5–10 %: the larger step when RPE is at or below this. */
    readonly bigStepRpe: number
    readonly timeStepSmall: number
    readonly timeStepBig: number
    /** Seconds are rounded to this step (a coach says 45 s, not 44 s). */
    readonly timeRounding: number
    /** Aerobic exercises grow at most this much volume per week (spec: 10 %). */
    readonly aerobicWeeklyCap: number
    /** Plateau: at least this many weeks of near-zero slope (spec: 3). */
    readonly plateauWeeks: number
    /** "Near zero": |slope| per week below this share of the median volume. */
    readonly plateauSlopeShare: number
    /** Weeks of history used for trends (spec: 6). */
    readonly trendWeeks: number
    /**
     * Weeks without any training after which the next week starts at the recovery level
     * (`deloadKeep`) instead of the old dose (trial #4, I1; detraining guidance).
     */
    readonly longBreakWeeks: number
    /** The fewest training days a week the schedule suggestion offers (ACSM: 2+). */
    readonly minScheduleDays: number
    /**
     * The most a goal may grow in one week, averaged over the weeks it stands (absent:
     * no cap beyond the per-rule steps). Rehabilitation uses 5 %: the pain light's
     * "green → increase activity 1–5 %" (spec, Shirley Ryan AbilityLab). A goal too
     * small for one unit grows by +1 only after standing long enough.
     */
    readonly weeklyIncreaseCap?: number
}

export const DEFAULT_PROGRESSION_POLICY: ProgressionPolicy = Object.freeze({
    holdBelow: 0.8,
    consistencyMin: 0.6,
    hardRpe: 9,
    easyRpe: 8,
    assumedRpe: 7,
    increaseWeeksBeforeDeload: 3,
    deloadKeep: 0.65,
    underperformCut: 0.1,
    bigStepRpe: 6,
    timeStepSmall: 0.05,
    timeStepBig: 0.1,
    timeRounding: 5,
    aerobicWeeklyCap: 0.1,
    plateauWeeks: 3,
    plateauSlopeShare: 0.02,
    trendWeeks: 6,
    longBreakWeeks: 3,
    minScheduleDays: 2,
})

/**
 * Rehabilitation (P3): the same rules with smaller steps. Every increase, reps and time
 * alike, stays within 5 % a week on average (trial: FINAL F12).
 */
export const REHAB_PROGRESSION_POLICY: ProgressionPolicy = Object.freeze({
    ...DEFAULT_PROGRESSION_POLICY,
    timeStepSmall: 0.05,
    timeStepBig: 0.05,
    aerobicWeeklyCap: 0.05,
    weeklyIncreaseCap: 0.05,
})

/** The progression policy for the user's goal ("재활" moves in small steps). */
export function progressionPolicyFor(
    goal: 'rehab' | 'fitness' | 'strength'
): ProgressionPolicy {
    return goal === 'rehab'
        ? REHAB_PROGRESSION_POLICY
        : DEFAULT_PROGRESSION_POLICY
}
