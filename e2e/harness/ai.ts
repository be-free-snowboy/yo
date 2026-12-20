import {
    LlmError,
    type LlmClient,
    type LlmCompletion,
    type LlmRequest,
    type PlanningPayload,
} from '@yo/ai'
import type { AiProvider, LlmClientFactory, SecretStore } from '@yo/application'
import { Result } from '@yo/domain'

/** What the fake model does with one request (it sees the payload like a model would). */
export type ModelTurn = (
    payload: PlanningPayload
) => Result<LlmCompletion, LlmError>

/**
 * A provider stand-in at the `LlmClient` boundary. Like the real clients it reads the
 * API key from the secure store at call time (the factory never sees a key) and fails
 * with `auth` when there is none; then it plays the next scripted turn.
 */
export class FakeModel implements LlmClient {
    readonly requests: LlmRequest[] = []
    private readonly turns: ModelTurn[] = []

    constructor(
        readonly provider: AiProvider,
        private readonly secrets: () => SecretStore,
        private readonly secretKey: string
    ) {}

    /** Queues the next answer. */
    willAnswer(turn: ModelTurn): this {
        this.turns.push(turn)
        return this
    }

    async complete(
        request: LlmRequest
    ): Promise<Result<LlmCompletion, LlmError>> {
        this.requests.push(request)
        const key = await this.secrets().get(this.secretKey)
        if (!key) return Result.err(new LlmError('auth'))
        const turn = this.turns.shift()
        if (!turn) throw new Error('FakeModel: no turn scripted')
        return turn(payloadOf(request))
    }
}

/** The JSON payload of a planning request's user turn. */
export function payloadOf(request: LlmRequest): PlanningPayload {
    const json = request.user.slice(request.user.indexOf('\n') + 1)
    return JSON.parse(json) as PlanningPayload
}

/** The composition root's `LlmClientFactory`, handing out the fake model. */
export class FakeProviders implements LlmClientFactory {
    readonly created: { provider: AiProvider; model: string | undefined }[] = []

    constructor(private readonly model: () => LlmClient) {}

    create(provider: AiProvider, model: string | undefined): LlmClient {
        this.created.push({ provider, model })
        return this.model()
    }
}
