import {
    AnthropicLlmClient,
    GeminiLlmClient,
    LlmError,
    OpenAiLlmClient,
    OpenRouterLlmClient,
    RetryPolicy,
    type HttpClient,
    type LlmClient,
    type RandomSource,
    type SdkFetch,
    type SecretStore,
    type Sleeper,
} from '@yo/ai'
import type { AiProvider, LlmClientFactory } from '@yo/application'
import { Result, type Clock } from '@yo/domain'

export interface LlmFactoryDeps {
    readonly http: HttpClient
    readonly fetch: SdkFetch
    readonly secrets: SecretStore
    readonly clock: Clock
    readonly random: RandomSource
    readonly sleeper: Sleeper
}

/**
 * Builds the connected provider's client from `@yo/ai` (§8). Anthropic goes through its
 * official SDK with the platform `fetch` (ADR 0009); the others share one HTTP client and
 * a bounded retry policy. Keys are read from the secure store by the clients at call
 * time — this factory never sees one. A provider without a model id (only Anthropic has
 * a default) yields a client that answers `unavailable`, so the weekly review falls back
 * to the rule engine instead of failing.
 */
export class YoLlmClientFactory implements LlmClientFactory {
    constructor(private readonly deps: LlmFactoryDeps) {}

    create(provider: AiProvider, model: string | undefined): LlmClient {
        const { http, secrets, clock, random, sleeper } = this.deps
        if (provider === 'anthropic')
            return new AnthropicLlmClient({
                secrets,
                fetch: this.deps.fetch,
                ...(model ? { model } : {}),
            })
        if (!model) return new UnconfiguredLlmClient(provider)
        const deps = {
            http,
            secrets,
            retry: new RetryPolicy({ sleeper, random, clock }),
        }
        switch (provider) {
            case 'openai':
                return new OpenAiLlmClient(deps, { model })
            case 'gemini':
                return new GeminiLlmClient(deps, { model })
            case 'openrouter':
                return new OpenRouterLlmClient(deps, { model })
        }
    }
}

class UnconfiguredLlmClient implements LlmClient {
    constructor(readonly provider: string) {}

    async complete(): ReturnType<LlmClient['complete']> {
        return Result.err(
            new LlmError('unavailable', { provider: this.provider })
        )
    }
}
