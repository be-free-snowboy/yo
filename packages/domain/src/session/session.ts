import { Result } from '../shared/result'
import { ValidationError } from '../shared/errors'
import type { PlanId, SessionId } from '../shared/ids'
import type { LocalDate } from '../shared/local-date'
import type { PainScore, Rpe } from '../shared/values'
import type { ReadinessCheck } from './readiness'
import type { SetLog } from './set-log'

/** Pain traffic light (spec "통증 신호등"). */
export type PainLight = 'green' | 'yellow' | 'red'

export interface SessionProps {
    readonly id: SessionId
    readonly date: LocalDate
    readonly planId?: PlanId
    readonly startedAt: number
    readonly endedAt?: number
    readonly rpe?: Rpe
    readonly readiness?: ReadinessCheck
    readonly painAfter?: PainScore
    readonly painNextMorning?: PainScore
    readonly light?: PainLight
    /** The 5-minute minimum version (counts for consistency). */
    readonly minimal: boolean
    readonly setLogs: readonly SetLog[]
}

/** One workout. Append-only while running; closed once `finish` is called. */
export class Session implements SessionProps {
    declare readonly id: SessionId
    declare readonly date: LocalDate
    declare readonly planId?: PlanId
    declare readonly startedAt: number
    declare readonly endedAt?: number
    declare readonly rpe?: Rpe
    declare readonly readiness?: ReadinessCheck
    declare readonly painAfter?: PainScore
    declare readonly painNextMorning?: PainScore
    declare readonly light?: PainLight
    declare readonly minimal: boolean
    declare readonly setLogs: readonly SetLog[]

    private constructor(props: SessionProps) {
        Object.assign(this, props)
        Object.freeze(this)
    }

    static start(input: {
        id: SessionId
        date: LocalDate
        startedAt: number
        planId?: PlanId
        readiness?: ReadinessCheck
        minimal?: boolean
    }): Session {
        return new Session({
            id: input.id,
            date: input.date,
            startedAt: input.startedAt,
            minimal: input.minimal ?? false,
            setLogs: Object.freeze([]),
            ...(input.planId ? { planId: input.planId } : {}),
            ...(input.readiness ? { readiness: input.readiness } : {}),
        })
    }

    static restore(props: SessionProps): Result<Session, ValidationError> {
        if (props.endedAt !== undefined && props.endedAt < props.startedAt) {
            return Result.err(
                new ValidationError(
                    'session.time',
                    'endedAt must not precede startedAt'
                )
            )
        }
        if (props.setLogs.some((l) => l.sessionId !== props.id)) {
            return Result.err(
                new ValidationError(
                    'session.logs',
                    'Set logs belong to another session'
                )
            )
        }
        const keys = new Set(
            props.setLogs.map((l) => `${l.setPieceId}#${l.setIndex}`)
        )
        if (keys.size !== props.setLogs.length) {
            return Result.err(
                new ValidationError(
                    'session.duplicate_set',
                    'A set was recorded twice'
                )
            )
        }
        if (
            props.light !== undefined &&
            !['green', 'yellow', 'red'].includes(props.light)
        ) {
            return Result.err(
                new ValidationError(
                    'session.light',
                    `Unknown pain light "${props.light}"`
                )
            )
        }
        return Result.ok(
            new Session({
                ...props,
                setLogs: Object.freeze([...props.setLogs]),
            })
        )
    }

    get isFinished(): boolean {
        return this.endedAt !== undefined
    }

    recordSet(log: SetLog): Result<Session, ValidationError> {
        if (this.isFinished)
            return Result.err(
                new ValidationError(
                    'session.closed',
                    'Cannot record sets on a finished session'
                )
            )
        if (log.sessionId !== this.id)
            return Result.err(
                new ValidationError(
                    'session.logs',
                    'Set log belongs to another session'
                )
            )
        const duplicate = this.setLogs.some(
            (l) =>
                l.setPieceId === log.setPieceId && l.setIndex === log.setIndex
        )
        if (duplicate)
            return Result.err(
                new ValidationError(
                    'session.duplicate_set',
                    'This set was already recorded'
                )
            )
        return Result.ok(
            this.with({ setLogs: Object.freeze([...this.setLogs, log]) })
        )
    }

    finish(endedAt: number, rpe?: Rpe): Result<Session, ValidationError> {
        if (this.isFinished)
            return Result.err(
                new ValidationError(
                    'session.closed',
                    'Session already finished'
                )
            )
        if (endedAt < this.startedAt)
            return Result.err(
                new ValidationError(
                    'session.time',
                    'endedAt must not precede startedAt'
                )
            )
        return Result.ok(
            this.with({ endedAt, ...(rpe !== undefined ? { rpe } : {}) })
        )
    }

    /** Post-workout answers can be given after finishing (summary screen). */
    withRpe(rpe: Rpe): Session {
        return this.with({ rpe })
    }

    withPainAfter(pain: PainScore, light: PainLight): Session {
        return this.with({ painAfter: pain, light })
    }

    withMorningPain(pain: PainScore, light: PainLight): Session {
        return this.with({ painNextMorning: pain, light })
    }

    /** Distinct days with at least one recorded set count as trained days. */
    hasWork(): boolean {
        return this.setLogs.some((l) => l.achieved > 0)
    }

    durationMs(): number | undefined {
        return this.endedAt === undefined
            ? undefined
            : this.endedAt - this.startedAt
    }

    toProps(): SessionProps {
        return { ...this }
    }

    private with(changes: Partial<SessionProps>): Session {
        return new Session({ ...this.toProps(), ...changes })
    }
}
