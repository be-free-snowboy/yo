import type { ProgramItem } from '@yo/coach'
import { ReadinessChecks, Result, type Clock } from '@yo/domain'
import type { Repositories } from '../ports/repositories'
import { ApplicationError } from '../shared/errors'
import { SessionProgramComposer } from '../shared/session-program'
import type { Outcome, UseCase } from '../shared/use-case'

export interface MinimumSessionInput {
    readonly cameraAvailable: boolean
    /** Optional readiness answers: the minimum session is built from the adjusted dose. */
    readonly readiness?: {
        readonly sleep: number
        readonly fatigue: number
        readonly pain: number
    }
}

export interface MinimumSessionPreview {
    readonly items: readonly ProgramItem[]
    readonly estimatedSeconds: number
}

/**
 * "최소 버전 세션" (P1): today's workout in five minutes — one set each, scaled targets,
 * short rests — for a busy day. It still counts for the consistency ring.
 */
export class BuildMinimumSession implements UseCase<
    MinimumSessionInput,
    MinimumSessionPreview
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

    async execute(input: MinimumSessionInput): Outcome<MinimumSessionPreview> {
        const readiness = input.readiness
            ? ReadinessChecks.parse(input.readiness)
            : undefined
        if (readiness && !readiness.ok) return Result.err(readiness.error)
        const composed = await this.composer.compose(this.deps.clock.today(), {
            cameraAvailable: input.cameraAvailable,
            minimal: true,
            ...(readiness ? { readiness: readiness.value } : {}),
        })
        if (composed.items.length === 0)
            return Result.err(
                new ApplicationError(
                    'workout.nothing_today',
                    'Nothing is planned today'
                )
            )
        return Result.ok({
            items: composed.items,
            estimatedSeconds: composed.estimatedSeconds,
        })
    }
}
