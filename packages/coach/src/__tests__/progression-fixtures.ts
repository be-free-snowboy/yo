import {
    GoalHistory,
    LocalDate,
    PainScore,
    ReadinessChecks,
    Rpe,
    SetLogs,
    type SetLog,
    SetPiece,
    Session,
    WeekPlan,
    asId,
    emptyWeekDays,
    type Exercise,
    type PainLight,
    type SetPieceId,
    type Weekday,
} from '@yo/domain'

export interface DayLog {
    readonly date: string
    /** Achieved amount per set, for each exercise key. */
    readonly sets: Readonly<Record<string, readonly number[]>>
    readonly rpe?: number
    readonly light?: PainLight
    readonly corrections?: number
    readonly countedBy?: 'camera' | 'manual' | 'timer'
    /** Exercise keys the user named as painful. */
    readonly painful?: readonly string[]
    readonly minimal?: boolean
    readonly readiness?: { sleep: number; fatigue: number; pain: number }
    /** Logged dose per set when lighter than the goal (marks the sets adjusted). */
    readonly dose?: number
}

let sessionSeq = 0

/** Builds a closed session from a compact description. */
export function session(
    day: DayLog,
    goals: ReadonlyMap<string, SetPiece>
): Session {
    const id = asId<'Session'>(`s-${++sessionSeq}`)
    const logs: SetLog[] = []
    for (const [key, sets] of Object.entries(day.sets)) {
        const goal = goals.get(key)
        if (!goal) throw new Error(`no goal for ${key}`)
        sets.forEach((achieved, setIndex) => {
            logs.push(
                SetLogs.create({
                    sessionId: id,
                    exerciseId: goal.exerciseId,
                    setPieceId: goal.id,
                    setIndex,
                    achieved,
                    target: day.dose ?? goal.amount,
                    ...(day.dose !== undefined && day.dose < goal.amount
                        ? { adjusted: true }
                        : {}),
                    targetType: goal.target.type,
                    countedBy:
                        day.countedBy ??
                        (goal.target.type === 'reps' ? 'camera' : 'timer'),
                    corrections: day.corrections ?? 0,
                    startedAt: 1000 * setIndex,
                    endedAt: 1000 * setIndex + 500,
                }).unwrap()
            )
        })
    }
    return Session.restore({
        id,
        date: LocalDate.of(day.date),
        startedAt: 0,
        endedAt: 10_000,
        minimal: day.minimal ?? false,
        setLogs: logs,
        ...(day.readiness
            ? { readiness: ReadinessChecks.parse(day.readiness).unwrap() }
            : {}),
        ...(day.painful
            ? {
                  painfulExercises: day.painful.map(
                      (k) => (goals.get(k) as SetPiece).exerciseId
                  ),
              }
            : {}),
        ...(day.rpe !== undefined ? { rpe: Rpe.of(day.rpe) } : {}),
        ...(day.light
            ? {
                  light: day.light,
                  painAfter: PainScore.of(
                      day.light === 'red' ? 7 : day.light === 'yellow' ? 4 : 1
                  ),
              }
            : {}),
    }).unwrap()
}

export function weekPlan(
    id: string,
    weekStart: string,
    pieces: readonly SetPieceId[],
    days: readonly Weekday[]
): WeekPlan {
    const layout = emptyWeekDays()
    for (const d of days) layout[d] = [...pieces]
    return WeekPlan.create({
        id: asId(id),
        weekStart: LocalDate.of(weekStart),
        days: layout,
        status: 'active',
    }).unwrap()
}

export function histories(
    ...pieces: SetPiece[]
): Map<Exercise['id'], GoalHistory> {
    const out = new Map<Exercise['id'], GoalHistory>()
    for (const p of pieces)
        out.set(
            p.exerciseId,
            (out.get(p.exerciseId) ?? new GoalHistory(p.exerciseId, [])).append(
                p
            )
        )
    return out
}
