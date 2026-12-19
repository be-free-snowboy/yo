import { PainTrafficLight, type PainVerdict } from '@yo/coach'
import {
    PainScore,
    Result,
    type DomainError,
    type ExerciseId,
    type PainLight,
    type Rpe as RpeValue,
    Rpe,
    type Session,
    type SessionId,
} from '@yo/domain'
import type { Repositories, UnitOfWork } from '../ports/repositories'
import { ApplicationError, AppErrors } from '../shared/errors'
import { transact } from '../shared/transaction'
import type { Outcome, UseCase } from '../shared/use-case'
import { BASELINE_DAYS, usualPain } from './pain-baseline'

export interface PainAnswerResult {
    readonly sessionId: SessionId
    readonly verdict: PainVerdict
    /**
     * Not green: ask "어느 운동이 아팠나요?" with these exercises. Unanswered, the light
     * applies to every exercise of the session.
     */
    readonly askWhichExercises: boolean
    readonly performedExercises: readonly {
        readonly exerciseId: ExerciseId
        readonly name: string
    }[]
}

type Deps = {
    readonly uow: UnitOfWork
    readonly light?: PainTrafficLight
}

/** Shared by the two pain questions: classify, store, and say what to ask next. */
abstract class PainAnswer<
    Input extends { readonly sessionId: SessionId },
> implements UseCase<Input, PainAnswerResult> {
    protected readonly light: PainTrafficLight

    constructor(protected readonly deps: Deps) {
        this.light = deps.light ?? new PainTrafficLight()
    }

    protected abstract answer(
        session: Session,
        input: Input,
        baseline: number
    ): Result<{ session: Session; verdict: PainVerdict }, DomainError>

    execute(input: Input): Outcome<PainAnswerResult> {
        return transact<PainAnswerResult>(this.deps.uow, async (repos) => {
            const session = await repos.sessions.get(input.sessionId)
            if (!session)
                return Result.err(
                    AppErrors.notFound('session', input.sessionId)
                )
            const recent = await repos.sessions.between(
                session.date.addDays(-BASELINE_DAYS),
                session.date
            )
            const answered = this.answer(session, input, usualPain(recent))
            if (!answered.ok) return Result.err(answered.error)
            await repos.sessions.save(answered.value.session)
            return Result.ok(
                await this.result(
                    repos,
                    answered.value.session,
                    answered.value.verdict
                )
            )
        })
    }

    /** Reads through the transaction's own repositories (never `deps.repos` inside it). */
    private async result(
        repos: Pick<Repositories, 'exercises'>,
        session: Session,
        verdict: PainVerdict
    ): Promise<PainAnswerResult> {
        const ids = [...new Set(session.setLogs.map((l) => l.exerciseId))]
        const performed = []
        for (const id of ids) {
            const exercise = await repos.exercises.get(id)
            performed.push({ exerciseId: id, name: exercise?.name ?? id })
        }
        return {
            sessionId: session.id,
            verdict,
            askWhichExercises: verdict.light !== 'green' && ids.length > 0,
            performedExercises: performed,
        }
    }
}

/** Pain right after the workout, with the session RPE (summary screen, spec "운동 실행" 3). */
export class RecordWorkoutSummary extends PainAnswer<{
    readonly sessionId: SessionId
    /** 0–10. */
    readonly painAfter: number
    /** 1–10, optional ("힘든 정도"). */
    readonly rpe?: number
}> {
    protected answer(
        session: Session,
        input: { painAfter: number; rpe?: number },
        baseline: number
    ): Result<{ session: Session; verdict: PainVerdict }, DomainError> {
        if (!session.isFinished)
            return Result.err(
                new ApplicationError(
                    'pain.session_running',
                    'Finish the workout before the summary'
                )
            )
        const pain = PainScore.parse(input.painAfter)
        if (!pain.ok) return Result.err(pain.error)
        let rpe: RpeValue | undefined
        if (input.rpe !== undefined) {
            const parsed = Rpe.parse(input.rpe)
            if (!parsed.ok) return Result.err(parsed.error)
            rpe = parsed.value
        }
        const verdict = this.light.classify({
            after: pain.value,
            ...(session.painNextMorning !== undefined
                ? { nextMorning: session.painNextMorning }
                : {}),
            baseline,
        })
        let next = session.withPainAfter(pain.value, verdict.light)
        if (rpe !== undefined) next = next.withRpe(rpe)
        return Result.ok({ session: next, verdict })
    }
}

/** The next-morning pain question (re-evaluates the provisional light). */
export class RecordMorningPain extends PainAnswer<{
    readonly sessionId: SessionId
    readonly pain: number
}> {
    protected answer(
        session: Session,
        input: { pain: number },
        baseline: number
    ): Result<{ session: Session; verdict: PainVerdict }, DomainError> {
        const pain = PainScore.parse(input.pain)
        if (!pain.ok) return Result.err(pain.error)
        // Unanswered after-session pain: judge the morning on its own (no rise to see).
        const after = session.painAfter ?? pain.value
        const verdict = this.light.classify({
            after,
            nextMorning: pain.value,
            baseline,
        })
        return Result.ok({
            session: session.withMorningPain(pain.value, verdict.light),
            verdict,
        })
    }
}

/**
 * "어느 운동이 아팠나요?": scopes a yellow or red light to the named exercises, so the
 * others keep progressing (trial #2, M8). An empty answer means "none of them".
 */
export class MarkPainfulExercises implements UseCase<
    {
        readonly sessionId: SessionId
        readonly exerciseIds: readonly ExerciseId[]
    },
    { readonly sessionId: SessionId; readonly light: PainLight | undefined }
> {
    constructor(private readonly deps: { readonly uow: UnitOfWork }) {}

    execute(input: {
        readonly sessionId: SessionId
        readonly exerciseIds: readonly ExerciseId[]
    }): Outcome<{ sessionId: SessionId; light: PainLight | undefined }> {
        return transact(this.deps.uow, async (repos) => {
            const session = await repos.sessions.get(input.sessionId)
            if (!session)
                return Result.err(
                    AppErrors.notFound('session', input.sessionId)
                )
            const marked = session.withPainfulExercises(input.exerciseIds)
            if (!marked.ok) return Result.err(marked.error)
            await repos.sessions.save(marked.value)
            return Result.ok({ sessionId: session.id, light: session.light })
        })
    }
}
