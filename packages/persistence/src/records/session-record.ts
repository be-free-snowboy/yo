import {
    LocalDate,
    PainScore,
    parseId,
    ReadinessChecks,
    Result,
    Rpe,
    Session,
    SetLogs,
    type ExerciseId,
    type SetLog,
    type ValidationError,
} from '@yo/domain'
import { D, type Infer } from '../codec/decoder'
import { COUNTED_BY, PAIN_LIGHTS, TARGET_TYPES } from './enums'
import { optionalId, present } from './ids'

export const SET_LOG_DATA = D.object({
    sessionId: D.string(),
    exerciseId: D.string(),
    setPieceId: D.string(),
    setIndex: D.integer(),
    achieved: D.integer(),
    target: D.integer(),
    targetType: D.oneOf(TARGET_TYPES),
    countedBy: D.oneOf(COUNTED_BY),
    corrections: D.integer(),
    range: D.number().optional(),
    avgHz: D.number().optional(),
    adjusted: D.boolean().optional(),
    startedAt: D.integer(),
    endedAt: D.integer(),
})

export type SetLogData = Infer<typeof SET_LOG_DATA>

export const SESSION_DATA = D.object({
    id: D.string(),
    date: D.string(),
    planId: D.string().optional(),
    startedAt: D.integer(),
    endedAt: D.integer().optional(),
    rpe: D.integer().optional(),
    readiness: D.object({
        sleep: D.integer(),
        fatigue: D.integer(),
        pain: D.integer(),
    }).optional(),
    painAfter: D.integer().optional(),
    painNextMorning: D.integer().optional(),
    light: D.oneOf(PAIN_LIGHTS).optional(),
    painfulExercises: D.array(D.string()).optional(),
    minimal: D.boolean(),
    /** In the order the sets were recorded. */
    setLogs: D.array(SET_LOG_DATA),
})

/** Plain, JSON-safe form of a `Session` with its set logs. */
export type SessionData = Infer<typeof SESSION_DATA>

/**
 * `Session` ⇄ `SessionData`. Every scored value goes through its value object
 * (`Rpe`, `PainScore`, `ReadinessChecks`), every log through `SetLogs.create`, and the
 * whole through `Session.restore`.
 */
export class SessionCodec {
    toData(session: Session): SessionData {
        return {
            id: session.id,
            date: session.date.toString(),
            ...present('planId', session.planId),
            startedAt: session.startedAt,
            ...present('endedAt', session.endedAt),
            ...present('rpe', session.rpe),
            ...present(
                'readiness',
                session.readiness && {
                    sleep: session.readiness.sleep,
                    fatigue: session.readiness.fatigue,
                    pain: session.readiness.pain,
                }
            ),
            ...present('painAfter', session.painAfter),
            ...present('painNextMorning', session.painNextMorning),
            ...present('light', session.light),
            ...present(
                'painfulExercises',
                session.painfulExercises && [...session.painfulExercises]
            ),
            minimal: session.minimal,
            setLogs: session.setLogs.map((log) => this.logToData(log)),
        }
    }

    toDomain(data: SessionData): Result<Session, ValidationError> {
        const id = parseId<'Session'>(data.id)
        if (!id.ok) return Result.err(id.error)
        const date = LocalDate.parse(data.date)
        if (!date.ok) return Result.err(date.error)
        const planId = optionalId<'WeekPlan'>(data.planId)
        if (!planId.ok) return Result.err(planId.error)
        const rpe = optional(data.rpe, (v) => Rpe.parse(v))
        if (!rpe.ok) return Result.err(rpe.error)
        const readiness = optional(data.readiness, (v) =>
            ReadinessChecks.parse(v)
        )
        if (!readiness.ok) return Result.err(readiness.error)
        const painAfter = optional(data.painAfter, (v) => PainScore.parse(v))
        if (!painAfter.ok) return Result.err(painAfter.error)
        const painNextMorning = optional(data.painNextMorning, (v) =>
            PainScore.parse(v)
        )
        if (!painNextMorning.ok) return Result.err(painNextMorning.error)
        const painful: ExerciseId[] = []
        for (const raw of data.painfulExercises ?? []) {
            const parsed = parseId<'Exercise'>(raw)
            if (!parsed.ok) return Result.err(parsed.error)
            painful.push(parsed.value)
        }
        const setLogs: SetLog[] = []
        for (const raw of data.setLogs) {
            const log = this.logToDomain(raw)
            if (!log.ok) return Result.err(log.error)
            setLogs.push(log.value)
        }
        return Session.restore({
            id: id.value,
            date: date.value,
            ...present('planId', planId.value),
            startedAt: data.startedAt,
            ...present('endedAt', data.endedAt),
            ...present('rpe', rpe.value),
            ...present('readiness', readiness.value),
            ...present('painAfter', painAfter.value),
            ...present('painNextMorning', painNextMorning.value),
            ...present('light', data.light),
            ...(data.painfulExercises !== undefined
                ? { painfulExercises: painful }
                : {}),
            minimal: data.minimal,
            setLogs,
        })
    }

    private logToData(log: SetLog): SetLogData {
        return {
            sessionId: log.sessionId,
            exerciseId: log.exerciseId,
            setPieceId: log.setPieceId,
            setIndex: log.setIndex,
            achieved: log.achieved,
            target: log.target,
            targetType: log.targetType,
            countedBy: log.countedBy,
            corrections: log.corrections,
            ...present('range', log.range),
            ...present('avgHz', log.avgHz),
            ...(log.adjusted ? { adjusted: true } : {}),
            startedAt: log.startedAt,
            endedAt: log.endedAt,
        }
    }

    private logToDomain(data: SetLogData): Result<SetLog, ValidationError> {
        const sessionId = parseId<'Session'>(data.sessionId)
        if (!sessionId.ok) return Result.err(sessionId.error)
        const exerciseId = parseId<'Exercise'>(data.exerciseId)
        if (!exerciseId.ok) return Result.err(exerciseId.error)
        const setPieceId = parseId<'SetPiece'>(data.setPieceId)
        if (!setPieceId.ok) return Result.err(setPieceId.error)
        const { adjusted, ...rest } = data
        return SetLogs.create({
            ...rest,
            ...(adjusted ? { adjusted: true } : {}),
            sessionId: sessionId.value,
            exerciseId: exerciseId.value,
            setPieceId: setPieceId.value,
        })
    }
}

function optional<I, O>(
    raw: I | undefined,
    parse: (value: I) => Result<O, ValidationError>
): Result<O | undefined, ValidationError> {
    return raw === undefined ? Result.ok(undefined) : parse(raw)
}
