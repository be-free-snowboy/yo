import type { ProgramItem, ReadinessAssessment } from '@yo/coach'
import {
    ReadinessChecks,
    Result,
    type Clock,
    type ExerciseId,
    type ReadinessCheck,
    type Weekday,
} from '@yo/domain'
import type { Repositories } from '../ports/repositories'
import { SessionProgramComposer } from '../shared/session-program'
import type { Outcome, UseCase } from '../shared/use-case'

export interface ReadinessAnswers {
    /** 1 = good, 2 = so-so, 3 = bad. */
    readonly sleep: number
    readonly fatigue: number
    /** 0–10. */
    readonly pain: number
    readonly cameraAvailable: boolean
    /** Another weekday of this week's plan, made up today (`TodayOverview.makeUp`). */
    readonly planDay?: Weekday
}

export interface ReadinessResult {
    readonly check: ReadinessCheck
    readonly assessment: ReadinessAssessment
    /** Today's workout adjusted to the check (goals untouched; reasons per item). */
    readonly items: readonly ProgramItem[]
    readonly estimatedSeconds: number
    /** Offered when the day is poor: the 5-minute version of the adjusted workout. */
    readonly minimum?: {
        readonly items: readonly ProgramItem[]
        readonly estimatedSeconds: number
    }
    readonly trialRequired: readonly ExerciseId[]
}

/**
 * "오늘 컨디션 체크" (P2): three taps → assessment → today's adjusted program, and the
 * minimum session when the day is poor. Nothing is stored: the check is saved with the
 * session when the workout starts (`StartWorkout` takes the same answers).
 */
export class CheckReadiness implements UseCase<
    ReadinessAnswers,
    ReadinessResult
> {
    private readonly composer: SessionProgramComposer

    constructor(
        private readonly deps: {
            readonly repos: Pick<
                Repositories,
                | 'plans'
                | 'setPieces'
                | 'exercises'
                | 'templates'
                | 'sessions'
                | 'profile'
                | 'settings'
            >
            readonly clock: Clock
        }
    ) {
        this.composer = new SessionProgramComposer(deps.repos)
    }

    async execute(answers: ReadinessAnswers): Outcome<ReadinessResult> {
        const check = ReadinessChecks.parse(answers)
        if (!check.ok) return Result.err(check.error)
        const today = this.deps.clock.today()
        const request = {
            cameraAvailable: answers.cameraAvailable,
            readiness: check.value,
            ...(answers.planDay ? { planDay: answers.planDay } : {}),
        }
        const adjusted = await this.composer.compose(today, request)
        const assessment = adjusted.assessment as ReadinessAssessment
        const minimum = assessment.suggestMinimum
            ? await this.composer.compose(today, { ...request, minimal: true })
            : undefined
        return Result.ok({
            check: check.value,
            assessment,
            items: adjusted.items,
            estimatedSeconds: adjusted.estimatedSeconds,
            ...(minimum
                ? {
                      minimum: {
                          items: minimum.items,
                          estimatedSeconds: minimum.estimatedSeconds,
                      },
                  }
                : {}),
            trialRequired: adjusted.trialRequired,
        })
    }
}
