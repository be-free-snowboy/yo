import type { Session, SetLog } from '@yo/domain'
import { SESSION_DATA, SessionCodec } from '../../records/session-record'
import type { SqlRow, SqlValue } from '../../sql/sql-database'
import { StatementBuilder, type RowValues } from '../../sql/statements'
import { CorruptionGuard, flag, nullable, rowIdOf } from './corruption-guard'

const SESSION_COLUMNS = [
    'id',
    'date',
    'plan_id',
    'started_at',
    'ended_at',
    'rpe',
    'readiness_sleep',
    'readiness_fatigue',
    'readiness_pain',
    'pain_after',
    'pain_next_morning',
    'light',
    'minimal',
    'painful_exercises',
] as const
const LOG_COLUMNS = [
    'session_id',
    'set_piece_id',
    'set_index',
    'position',
    'exercise_id',
    'achieved',
    'target',
    'target_type',
    'counted_by',
    'corrections',
    'range_of_motion',
    'avg_hz',
    'started_at',
    'ended_at',
    'adjusted',
] as const
type SessionColumn = (typeof SESSION_COLUMNS)[number]

/** `sessions` + `set_logs` ⇄ `Session`; logs keep their recording order (`position`). */
export class SessionRows {
    readonly sessions = new StatementBuilder<SessionColumn>(
        'sessions',
        SESSION_COLUMNS
    )
    readonly logs = new StatementBuilder('set_logs', LOG_COLUMNS)
    private readonly guard = new CorruptionGuard('sessions')
    private readonly codec = new SessionCodec()

    toRow(session: Session): RowValues<SessionColumn> {
        const r = session.readiness
        return {
            id: session.id,
            date: session.date.toString(),
            plan_id: session.planId ?? null,
            started_at: session.startedAt,
            ended_at: session.endedAt ?? null,
            rpe: session.rpe ?? null,
            readiness_sleep: r?.sleep ?? null,
            readiness_fatigue: r?.fatigue ?? null,
            readiness_pain: r?.pain ?? null,
            pain_after: session.painAfter ?? null,
            pain_next_morning: session.painNextMorning ?? null,
            light: session.light ?? null,
            minimal: session.minimal ? 1 : 0,
            painful_exercises:
                session.painfulExercises === undefined
                    ? null
                    : JSON.stringify(session.painfulExercises),
        }
    }

    logParams(session: Session): SqlValue[][] {
        return session.setLogs.map((log: SetLog, position) => [
            log.sessionId,
            log.setPieceId,
            log.setIndex,
            position,
            log.exerciseId,
            log.achieved,
            log.target,
            log.targetType,
            log.countedBy,
            log.corrections,
            log.range ?? null,
            log.avgHz ?? null,
            log.startedAt,
            log.endedAt,
            log.adjusted ? 1 : 0,
        ])
    }

    /** `logs` are this session's set-log rows ordered by position. */
    fromRows(row: SqlRow, logs: readonly SqlRow[]): Session {
        const id = rowIdOf(row.id)
        const sleep = nullable(row.readiness_sleep)
        const data = this.guard.shape(id, SESSION_DATA, {
            id: row.id,
            date: row.date,
            planId: nullable(row.plan_id),
            startedAt: row.started_at,
            endedAt: nullable(row.ended_at),
            rpe: nullable(row.rpe),
            readiness:
                sleep === undefined
                    ? undefined
                    : {
                          sleep,
                          fatigue: row.readiness_fatigue,
                          pain: row.readiness_pain,
                      },
            painAfter: nullable(row.pain_after),
            painNextMorning: nullable(row.pain_next_morning),
            light: nullable(row.light),
            minimal: flag(row.minimal),
            painfulExercises: jsonList(row.painful_exercises),
            setLogs: logs.map((log) => ({
                sessionId: log.session_id,
                exerciseId: log.exercise_id,
                setPieceId: log.set_piece_id,
                setIndex: log.set_index,
                achieved: log.achieved,
                target: log.target,
                targetType: log.target_type,
                countedBy: log.counted_by,
                corrections: log.corrections,
                range: nullable(log.range_of_motion),
                avgHz: nullable(log.avg_hz),
                startedAt: log.started_at,
                endedAt: log.ended_at,
                adjusted: flag(log.adjusted) ? true : undefined,
            })),
        })
        return this.guard.domain(id, this.codec.toDomain(data))
    }
}

/** NULL → undefined; otherwise the stored JSON (shape checked by the decoder). */
function jsonList(value: SqlValue | undefined): unknown {
    if (value === null || value === undefined) return undefined
    try {
        return JSON.parse(String(value)) as unknown
    } catch {
        return value
    }
}
