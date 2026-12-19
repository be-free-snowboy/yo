import {
    DomainError,
    Result,
    type CountedBy,
    type ExerciseId,
    type SetPieceId,
} from '@yo/domain'
import {
    ProgramItems,
    type CountingMode,
    type ProgramItem,
    type WorkoutProgram,
} from './workout-program'

/** Position in the program: item index and 0-based set index. */
export interface Cursor {
    readonly item: number
    readonly set: number
}

export type ActivePhase =
    | {
          readonly kind: 'prepare'
          readonly cursor: Cursor
          readonly startedAt: number
          readonly endsAt: number
      }
    | {
          readonly kind: 'work'
          readonly cursor: Cursor
          /** When the set really began; never moved by a pause (it is logged). */
          readonly startedAt: number
          readonly endsAt?: number
          /** Time spent paused inside this set, so elapsed work excludes it. */
          readonly pausedMs?: number
      }
    | {
          readonly kind: 'rest'
          readonly next: Cursor
          readonly startedAt: number
          readonly endsAt: number
      }

export type RunnerPhase =
    | { readonly kind: 'idle' }
    | ActivePhase
    | {
          readonly kind: 'paused'
          readonly at: number
          readonly previous: ActivePhase
      }
    | {
          readonly kind: 'finished'
          readonly at: number
          readonly reason: 'completed' | 'ended'
      }

/** Everything needed to write a `SetLog` for a finished set. */
export interface CompletedSet {
    readonly cursor: Cursor
    readonly exerciseId: ExerciseId
    readonly setPieceId: SetPieceId
    readonly target: number
    readonly targetType: 'reps' | 'time'
    readonly achieved: number
    readonly countedBy: CountedBy
    readonly corrections: number
    readonly range?: number
    readonly avgHz?: number
    readonly startedAt: number
    readonly endedAt: number
    /** Done at a lighter amount than the goal (readiness or minimum session; M4). */
    readonly adjusted: boolean
}

export type RunnerEvent =
    | {
          readonly type: 'phase'
          readonly phase: RunnerPhase
          readonly at: number
      }
    | {
          readonly type: 'setCompleted'
          readonly set: CompletedSet
          readonly at: number
      }
    | {
          readonly type: 'finished'
          readonly at: number
          readonly reason: 'completed' | 'ended'
          readonly completedSets: number
          readonly metSets: number
          readonly plannedSets: number
      }
    | { readonly type: 'paused' | 'resumed'; readonly at: number }

/** Result of a set counted by camera or by hand. */
export interface SetOutcome {
    readonly achieved: number
    readonly countedBy: Extract<CountedBy, 'camera' | 'manual'>
    readonly corrections?: number
    readonly range?: number
    readonly avgHz?: number
    /** When the set really started (camera ready pose), if known. */
    readonly startedAt?: number
}

export class RunnerError extends DomainError {}

export interface RunnerOptions {
    /** Countdown before the first timed or manual set (spec "준비 3초"). */
    readonly prepareMs: number
}

export interface RunnerSnapshot {
    readonly phase: RunnerPhase['kind']
    readonly item?: ProgramItem
    readonly cursor?: Cursor
    /** 1-based set number and the item's total sets. */
    readonly setNumber?: number
    readonly setsInItem?: number
    readonly mode?: CountingMode
    readonly remainingMs?: number
    /** 0 → 1 through the current timed phase. */
    readonly progress?: number
    readonly completedSets: number
    readonly plannedSets: number
}

/**
 * Deterministic wall-clock state machine for one workout
 * (spec "준비·운동·휴식 자동 전환").
 *
 * Time is computed, never accumulated (Yo invariant 6): every timed phase stores its
 * deadline, and `advance(now)` returns every transition that happened since the last
 * call — including whole timed sets that elapsed while the app was suspended, which are
 * recorded automatically ("이미 지난 세트는 자동으로 기록됩니다"). Camera and manual
 * sets end through `completeSet`.
 */
export class WorkoutRunner {
    private state: RunnerPhase = { kind: 'idle' }
    private readonly completed: CompletedSet[] = []
    /** Transitions applied by a catch-up but not yet returned to the caller. */
    private pending: RunnerEvent[] = []
    private readonly options: RunnerOptions

    constructor(
        readonly program: WorkoutProgram,
        options: Partial<RunnerOptions> = {}
    ) {
        this.options = { prepareMs: 3000, ...options }
    }

    get phase(): RunnerPhase {
        return this.state
    }

    get completedSets(): readonly CompletedSet[] {
        return this.completed
    }

    start(now: number): Result<RunnerEvent[], RunnerError> {
        if (this.state.kind !== 'idle') return this.invalid('start')
        return Result.ok(this.begin({ item: 0, set: 0 }, now, true))
    }

    /** Applies every time-based transition up to `now`. */
    advance(now: number): RunnerEvent[] {
        return [...this.drain(), ...this.catchUp(now)]
    }

    /**
     * Every command first applies what elapsed while the app was suspended (invariant
     * 6), so "끝내기" or a pause after unlocking never loses or replays sets (trial #2,
     * M1). Caught-up events are returned with the command's own events; if the command
     * is refused they stay pending and come with the next call.
     */
    private command(
        now: number,
        action: () => Result<RunnerEvent[], RunnerError>
    ): Result<RunnerEvent[], RunnerError> {
        this.pending.push(...this.catchUp(now))
        if (this.state.kind === 'finished' && this.pending.length > 0)
            return Result.ok(this.drain())
        const result = action()
        return result.ok
            ? Result.ok([...this.drain(), ...result.value])
            : result
    }

    private drain(): RunnerEvent[] {
        const out = this.pending
        this.pending = []
        return out
    }

    private catchUp(now: number): RunnerEvent[] {
        const events: RunnerEvent[] = []
        for (let guard = 0; guard < 10_000; guard++) {
            const s = this.state
            if (s.kind === 'prepare' && now >= s.endsAt) {
                events.push(...this.enterWork(s.cursor, s.endsAt))
            } else if (
                s.kind === 'work' &&
                s.endsAt !== undefined &&
                now >= s.endsAt
            ) {
                const item = this.itemAt(s.cursor)
                events.push(
                    ...this.finishSet(
                        s.cursor,
                        item,
                        {
                            achieved: ProgramItems.amount(item),
                            countedBy: 'timer',
                        },
                        s.startedAt,
                        s.endsAt
                    )
                )
            } else if (s.kind === 'rest' && now >= s.endsAt) {
                events.push(...this.begin(s.next, s.endsAt, false))
            } else {
                break
            }
        }
        return events
    }

    /** Ends the current camera/manual set with what was counted. */
    completeSet(
        outcome: SetOutcome,
        now: number
    ): Result<RunnerEvent[], RunnerError> {
        return this.command(now, () => {
            const s = this.state
            if (s.kind !== 'work') return this.invalid('completeSet')
            const item = this.itemAt(s.cursor)
            if (item.mode === 'timer')
                return this.invalid('completeSet on a timer set')
            if (!Number.isInteger(outcome.achieved) || outcome.achieved < 0) {
                return Result.err(
                    new RunnerError(
                        'runner.achieved',
                        'achieved must be a non-negative integer'
                    )
                )
            }
            const startedAt = Math.max(
                s.startedAt,
                Math.min(outcome.startedAt ?? s.startedAt, now)
            )
            return Result.ok(
                this.finishSet(s.cursor, item, outcome, startedAt, now)
            )
        })
    }

    /** Skips the countdown, the rest, or ends a timed set early (achieved = elapsed). */
    skip(now: number): Result<RunnerEvent[], RunnerError> {
        return this.command(now, () => {
            const s = this.state
            if (s.kind === 'prepare')
                return Result.ok(this.enterWork(s.cursor, now))
            if (s.kind === 'rest')
                return Result.ok(this.begin(s.next, now, false))
            if (s.kind === 'work' && s.endsAt !== undefined) {
                const item = this.itemAt(s.cursor)
                const elapsed = Math.max(
                    0,
                    Math.floor((now - s.startedAt - (s.pausedMs ?? 0)) / 1000)
                )
                return Result.ok(
                    this.finishSet(
                        s.cursor,
                        item,
                        {
                            achieved: Math.min(
                                elapsed,
                                ProgramItems.amount(item)
                            ),
                            countedBy: 'timer',
                        },
                        s.startedAt,
                        now
                    )
                )
            }
            return this.invalid('skip')
        })
    }

    pause(now: number): Result<RunnerEvent[], RunnerError> {
        return this.command(now, () => {
            const s = this.state
            if (s.kind !== 'prepare' && s.kind !== 'work' && s.kind !== 'rest')
                return this.invalid('pause')
            this.state = { kind: 'paused', at: now, previous: s }
            return Result.ok([{ type: 'paused', at: now }])
        })
    }

    /** Resumes with every deadline shifted by the paused duration. */
    resume(now: number): Result<RunnerEvent[], RunnerError> {
        const s = this.state
        if (s.kind !== 'paused') return this.invalid('resume')
        const shift = Math.max(0, now - s.at)
        const p = s.previous
        this.state =
            p.kind === 'work'
                ? {
                      ...p,
                      pausedMs: (p.pausedMs ?? 0) + shift,
                      ...(p.endsAt !== undefined
                          ? { endsAt: p.endsAt + shift }
                          : {}),
                  }
                : {
                      ...p,
                      startedAt: p.startedAt + shift,
                      endsAt: p.endsAt + shift,
                  }
        return Result.ok([
            { type: 'resumed', at: now },
            { type: 'phase', phase: this.state, at: now },
        ])
    }

    /** Ends the workout early; completed sets stay recorded. */
    end(now: number): Result<RunnerEvent[], RunnerError> {
        return this.command(now, () => {
            if (this.state.kind === 'finished' || this.state.kind === 'idle')
                return this.invalid('end')
            return Result.ok(this.finish(now, 'ended'))
        })
    }

    snapshot(now: number): RunnerSnapshot {
        const base = {
            completedSets: this.completed.length,
            plannedSets: this.program.totalSets,
        }
        const s =
            this.state.kind === 'paused' ? this.state.previous : this.state
        const at = this.state.kind === 'paused' ? this.state.at : now
        if (s.kind === 'idle' || s.kind === 'finished')
            return { ...base, phase: this.state.kind }
        const cursor = s.kind === 'rest' ? s.next : s.cursor
        const item = this.itemAt(cursor)
        const timed = s.kind === 'work' ? s.endsAt : s.endsAt
        const remaining =
            timed === undefined ? undefined : Math.max(0, timed - at)
        const paused = s.kind === 'work' ? (s.pausedMs ?? 0) : 0
        const duration =
            timed === undefined ? undefined : timed - s.startedAt - paused
        return {
            ...base,
            phase: this.state.kind,
            item,
            cursor,
            setNumber: cursor.set + 1,
            setsInItem: item.dose.sets,
            mode: item.mode,
            ...(remaining !== undefined ? { remainingMs: remaining } : {}),
            ...(remaining !== undefined && duration
                ? {
                      progress: Math.min(
                          1,
                          Math.max(0, 1 - remaining / duration)
                      ),
                  }
                : {}),
        }
    }

    private begin(cursor: Cursor, at: number, first: boolean): RunnerEvent[] {
        const item = this.itemAt(cursor)
        if (first && item.mode !== 'camera' && this.options.prepareMs > 0) {
            this.state = {
                kind: 'prepare',
                cursor,
                startedAt: at,
                endsAt: at + this.options.prepareMs,
            }
            return [{ type: 'phase', phase: this.state, at }]
        }
        return this.enterWork(cursor, at)
    }

    private enterWork(cursor: Cursor, at: number): RunnerEvent[] {
        const item = this.itemAt(cursor)
        this.state =
            item.mode === 'timer'
                ? {
                      kind: 'work',
                      cursor,
                      startedAt: at,
                      endsAt: at + ProgramItems.amount(item) * 1000,
                  }
                : { kind: 'work', cursor, startedAt: at }
        return [{ type: 'phase', phase: this.state, at }]
    }

    private finishSet(
        cursor: Cursor,
        item: ProgramItem,
        outcome: {
            achieved: number
            countedBy: CountedBy
            corrections?: number
            range?: number
            avgHz?: number
        },
        startedAt: number,
        endedAt: number
    ): RunnerEvent[] {
        const set: CompletedSet = {
            cursor,
            exerciseId: item.exercise.id,
            setPieceId: item.setPiece.id,
            target: ProgramItems.amount(item),
            targetType: item.dose.target.type,
            achieved: outcome.achieved,
            countedBy: outcome.countedBy,
            corrections: outcome.corrections ?? 0,
            ...(outcome.range !== undefined ? { range: outcome.range } : {}),
            ...(outcome.avgHz !== undefined ? { avgHz: outcome.avgHz } : {}),
            startedAt,
            endedAt,
            adjusted: ProgramItems.amount(item) < item.setPiece.amount,
        }
        this.completed.push(set)
        const events: RunnerEvent[] = [
            { type: 'setCompleted', set, at: endedAt },
        ]
        const next = this.nextCursor(cursor)
        if (!next) return [...events, ...this.finish(endedAt, 'completed')]
        const restMs = item.dose.restSec * 1000
        if (restMs === 0)
            return [...events, ...this.begin(next, endedAt, false)]
        this.state = {
            kind: 'rest',
            next,
            startedAt: endedAt,
            endsAt: endedAt + restMs,
        }
        return [...events, { type: 'phase', phase: this.state, at: endedAt }]
    }

    private finish(at: number, reason: 'completed' | 'ended'): RunnerEvent[] {
        this.state = { kind: 'finished', at, reason }
        const metSets = this.completed.filter(
            (s) => s.achieved >= s.target
        ).length
        return [
            { type: 'phase', phase: this.state, at },
            {
                type: 'finished',
                at,
                reason,
                completedSets: this.completed.length,
                metSets,
                plannedSets: this.program.totalSets,
            },
        ]
    }

    private nextCursor(cursor: Cursor): Cursor | undefined {
        const item = this.itemAt(cursor)
        if (cursor.set + 1 < item.dose.sets)
            return { item: cursor.item, set: cursor.set + 1 }
        return cursor.item + 1 < this.program.items.length
            ? { item: cursor.item + 1, set: 0 }
            : undefined
    }

    private itemAt(cursor: Cursor): ProgramItem {
        const item = this.program.item(cursor.item)
        if (!item)
            throw new RunnerError(
                'runner.cursor',
                `No program item at ${cursor.item}`
            )
        return item
    }

    private invalid(action: string): Result<RunnerEvent[], RunnerError> {
        return Result.err(
            new RunnerError(
                'runner.invalid_transition',
                `Cannot ${action} while ${this.state.kind}`
            )
        )
    }
}
