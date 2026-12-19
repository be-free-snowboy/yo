import { Result } from '../shared/result'
import { ValidationError } from '../shared/errors'
import type { ExerciseId, SessionId, SetPieceId } from '../shared/ids'

export type CountedBy = 'camera' | 'timer' | 'manual'

/** What actually happened in one set. */
export interface SetLog {
    readonly sessionId: SessionId
    readonly exerciseId: ExerciseId
    readonly setPieceId: SetPieceId
    /** 0-based index within the set piece. */
    readonly setIndex: number
    /** Reps or seconds achieved. */
    readonly achieved: number
    /** Target for this set at the time (reps or seconds), for achievement rings. */
    readonly target: number
    readonly targetType: 'reps' | 'time'
    readonly countedBy: CountedBy
    /** Manual +/− adjustments (count-quality diagnostic). */
    readonly corrections: number
    /** Mean range of motion of camera reps. */
    readonly range?: number
    /** Achieved pose-inference rate (count-quality diagnostic). */
    readonly avgHz?: number
    /**
     * The set was done at a dose lighter than the goal (readiness-adjusted or the
     * 5-minute minimum session). It counts for rings and consistency, never as evidence
     * that the goal is easy (trial #2, M4).
     */
    readonly adjusted?: boolean
    readonly startedAt: number
    readonly endedAt: number
}

export const SetLogs = {
    create(input: SetLog): Result<SetLog, ValidationError> {
        if (!['camera', 'timer', 'manual'].includes(input.countedBy))
            return Result.err(
                new ValidationError(
                    'set_log.counted_by',
                    `Unknown countedBy "${input.countedBy}"`
                )
            )
        if (input.targetType !== 'reps' && input.targetType !== 'time')
            return Result.err(
                new ValidationError(
                    'set_log.target_type',
                    `Unknown targetType "${input.targetType}"`
                )
            )
        const fail = (code: string, message: string) =>
            Result.err<ValidationError, SetLog>(
                new ValidationError(`set_log.${code}`, message)
            )
        if (!Number.isInteger(input.setIndex) || input.setIndex < 0)
            return fail('index', 'setIndex must be a non-negative integer')
        if (!(Number.isInteger(input.achieved) && input.achieved >= 0))
            return fail('achieved', 'achieved must be a non-negative integer')
        if (!(Number.isInteger(input.target) && input.target > 0))
            return fail('target', 'target must be a positive integer')
        if (!(Number.isInteger(input.corrections) && input.corrections >= 0))
            return fail(
                'corrections',
                'corrections must be a non-negative integer'
            )
        if (input.countedBy === 'camera' && input.targetType !== 'reps')
            return fail(
                'counted_by',
                'camera counting only applies to repetition targets'
            )
        if (input.countedBy === 'timer' && input.targetType !== 'time')
            return fail(
                'counted_by',
                'timer counting only applies to time targets'
            )
        if (!(input.endedAt >= input.startedAt))
            return fail('time', 'endedAt must not precede startedAt')
        if (
            input.avgHz !== undefined &&
            !(Number.isFinite(input.avgHz) && input.avgHz >= 0)
        )
            return fail('avg_hz', 'avgHz must be finite and non-negative')
        if (input.range !== undefined && !Number.isFinite(input.range))
            return fail('range', 'range must be finite')
        return Result.ok(Object.freeze({ ...input }))
    },
    /** achieved ÷ target, capped at 1 (per-set achievement, ADR 0007). */
    achievement(log: SetLog): number {
        return Math.min(log.achieved / log.target, 1)
    },
    met(log: SetLog): boolean {
        return log.achieved >= log.target
    },
} as const
