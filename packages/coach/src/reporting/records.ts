import type { ExerciseId, LocalDate, Session, Weekday } from '@yo/domain'

export interface ExerciseRecords {
    readonly exerciseId: ExerciseId
    /** Most reps in one set. */
    readonly mostReps?: { readonly value: number; readonly date: LocalDate }
    /** Longest timed set in seconds. */
    readonly longestHold?: { readonly value: number; readonly date: LocalDate }
    /** Largest weekly volume (Σ achieved). */
    readonly bestWeek?: {
        readonly value: number
        readonly weekStart: LocalDate
    }
}

export interface NewRecord {
    readonly exerciseId: ExerciseId
    readonly kind: 'mostReps' | 'longestHold' | 'bestWeek'
    readonly value: number
    readonly previous: number
}

/** Personal records (spec "개인 기록"), recomputed from the logs. */
export class PersonalRecords {
    constructor(private readonly weekStartsOn: Weekday) {}

    compute(sessions: readonly Session[]): Map<ExerciseId, ExerciseRecords> {
        const out = new Map<
            ExerciseId,
            { -readonly [K in keyof ExerciseRecords]: ExerciseRecords[K] }
        >()
        const weekly = new Map<
            string,
            { exerciseId: ExerciseId; weekStart: LocalDate; value: number }
        >()
        const ordered = sessions.toSorted(
            (a, b) => a.date.compare(b.date) || a.startedAt - b.startedAt
        )
        for (const session of ordered) {
            const weekStart = session.date.startOfWeek(this.weekStartsOn)
            for (const log of session.setLogs) {
                const rec = out.get(log.exerciseId) ?? {
                    exerciseId: log.exerciseId,
                }
                if (
                    log.targetType === 'reps' &&
                    log.achieved > (rec.mostReps?.value ?? 0)
                )
                    rec.mostReps = { value: log.achieved, date: session.date }
                if (
                    log.targetType === 'time' &&
                    log.achieved > (rec.longestHold?.value ?? 0)
                )
                    rec.longestHold = {
                        value: log.achieved,
                        date: session.date,
                    }
                out.set(log.exerciseId, rec)
                const key = `${log.exerciseId}@${weekStart.toString()}`
                const w = weekly.get(key) ?? {
                    exerciseId: log.exerciseId,
                    weekStart,
                    value: 0,
                }
                w.value += log.achieved
                weekly.set(key, w)
            }
        }
        for (const w of weekly.values()) {
            const rec = out.get(w.exerciseId)
            if (rec && w.value > (rec.bestWeek?.value ?? 0))
                rec.bestWeek = { value: w.value, weekStart: w.weekStart }
        }
        return out as Map<ExerciseId, ExerciseRecords>
    }

    /** Records set in the given week, compared with everything before it. */
    newIn(weekStart: LocalDate, sessions: readonly Session[]): NewRecord[] {
        const before = this.compute(
            sessions.filter((s) => s.date.isBefore(weekStart))
        )
        const upTo = this.compute(
            sessions.filter((s) => s.date.isBefore(weekStart.addDays(7)))
        )
        const out: NewRecord[] = []
        for (const [id, now] of upTo) {
            const old = before.get(id)
            // A first-ever week is not a "record": there is nothing to beat yet.
            if (!old) continue
            const check = (
                kind: NewRecord['kind'],
                value: number | undefined,
                previous: number | undefined
            ) => {
                if (
                    value !== undefined &&
                    previous !== undefined &&
                    value > previous
                )
                    out.push({ exerciseId: id, kind, value, previous })
            }
            check('mostReps', now.mostReps?.value, old.mostReps?.value)
            check('longestHold', now.longestHold?.value, old.longestHold?.value)
            check('bestWeek', now.bestWeek?.value, old.bestWeek?.value)
        }
        return out
    }
}
