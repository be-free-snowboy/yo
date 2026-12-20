import {
    ANTHROPIC_DEFAULT_MODEL,
    ANTHROPIC_SECRET_KEY,
    GEMINI_SECRET_KEY,
    OPENAI_SECRET_KEY,
    OPENROUTER_SECRET_KEY,
    type OpenRouterAuth,
    type OpenRouterAuthStart,
} from '@yo/ai'
import { Result } from '@yo/domain'
import { isAiProvider, type AiProvider } from '../ports/llm'
import type { Repositories, UnitOfWork } from '../ports/repositories'
import type { SecretStore } from '../ports/secrets'
import { ApplicationError } from '../shared/errors'
import { SettingKeys } from '../shared/setting-keys'
import type { Outcome, UseCase } from '../shared/use-case'

/** Where each provider's key lives in the OS secure store (shared with the clients). */
export const AI_SECRET_KEYS: Readonly<Record<AiProvider, string>> = {
    anthropic: ANTHROPIC_SECRET_KEY,
    openai: OPENAI_SECRET_KEY,
    gemini: GEMINI_SECRET_KEY,
    openrouter: OPENROUTER_SECRET_KEY,
}

const MODEL_MAX = 200

export interface AiConnection {
    readonly provider?: AiProvider
    readonly model?: string
    /** A key is stored for the provider (it is never read back to the UI). */
    readonly connected: boolean
}

type SettingsDeps = {
    readonly uow: UnitOfWork
    readonly repos: Pick<Repositories, 'settings'>
    readonly secrets: SecretStore
}

/** Which provider is configured, and whether its key is present. */
export class GetAiConnection implements UseCase<void, AiConnection> {
    constructor(private readonly deps: SettingsDeps) {}

    async execute(): Outcome<AiConnection> {
        const { repos, secrets } = this.deps
        const raw = await repos.settings.get(SettingKeys.aiProvider)
        if (!raw || !isAiProvider(raw)) return Result.ok({ connected: false })
        const model = await repos.settings.get(SettingKeys.aiModel)
        const key = await secrets.get(AI_SECRET_KEYS[raw])
        return Result.ok({
            provider: raw,
            ...(model ? { model } : {}),
            connected: key !== undefined && key.length > 0,
        })
    }
}

/** Validates a model id: Anthropic has a default; the others are configuration. */
function modelFor(
    provider: AiProvider,
    model: string | undefined
): Result<string, ApplicationError> {
    const trimmed = model?.trim()
    if (trimmed && trimmed.length <= MODEL_MAX && !/\s/.test(trimmed))
        return Result.ok(trimmed)
    if (!trimmed && provider === 'anthropic')
        return Result.ok(ANTHROPIC_DEFAULT_MODEL)
    return Result.err(
        new ApplicationError(
            'ai.model_required',
            `Choose a model for ${provider}`
        )
    )
}

async function remember(
    uow: UnitOfWork,
    provider: AiProvider,
    model: string
): Promise<void> {
    await uow.run(async (repos) => {
        await repos.settings.set(SettingKeys.aiProvider, provider)
        await repos.settings.set(SettingKeys.aiModel, model)
    })
}

export interface ApiKeyInput {
    readonly provider: AiProvider
    readonly apiKey: string
    readonly model?: string
}

/**
 * "직접 API 키 입력" (BYOK): the key goes to the OS secure store only — never to
 * settings, logs or backups (invariant 1); settings keep the provider and model.
 */
export class SaveAiApiKey implements UseCase<ApiKeyInput, AiConnection> {
    constructor(private readonly deps: SettingsDeps) {}

    async execute(input: ApiKeyInput): Outcome<AiConnection> {
        if (!isAiProvider(input.provider))
            return Result.err(
                new ApplicationError(
                    'ai.provider',
                    `Unknown AI provider "${String(input.provider)}"`
                )
            )
        const key = input.apiKey.trim()
        if (key.length < 8 || /\s/.test(key))
            return Result.err(
                new ApplicationError(
                    'ai.key_invalid',
                    'This does not look like an API key'
                )
            )
        const model = modelFor(input.provider, input.model)
        if (!model.ok) return Result.err(model.error)
        await this.deps.secrets.set(AI_SECRET_KEYS[input.provider], key)
        await remember(this.deps.uow, input.provider, model.value)
        return Result.ok({
            provider: input.provider,
            model: model.value,
            connected: true,
        })
    }
}

/**
 * "OpenRouter 계정 연결" by OAuth PKCE: `start` returns the URL to open in the system
 * browser; `complete` takes the callback's code and stores the key — no key is ever
 * copied by the user.
 */
export class ConnectOpenRouter {
    constructor(
        private readonly deps: SettingsDeps & { readonly auth: OpenRouterAuth }
    ) {}

    async start(): Outcome<OpenRouterAuthStart> {
        const started = await this.deps.auth.start()
        return started.ok ? Result.ok(started.value) : Result.err(started.error)
    }

    async complete(input: {
        readonly code: string
        readonly state?: string
        readonly model: string
    }): Outcome<AiConnection> {
        const model = modelFor('openrouter', input.model)
        if (!model.ok) return Result.err(model.error)
        const done = await this.deps.auth.complete({
            code: input.code,
            ...(input.state !== undefined ? { state: input.state } : {}),
        })
        if (!done.ok) return Result.err(done.error)
        await remember(this.deps.uow, 'openrouter', model.value)
        return Result.ok({
            provider: 'openrouter',
            model: model.value,
            connected: true,
        })
    }
}

/** "연결 해제": deletes the stored key of every provider and the AI settings. */
export class DisconnectAi implements UseCase<void, AiConnection> {
    constructor(private readonly deps: SettingsDeps) {}

    async execute(): Outcome<AiConnection> {
        for (const key of Object.values(AI_SECRET_KEYS))
            await this.deps.secrets.delete(key)
        await this.deps.uow.run(async (repos) => {
            await repos.settings.delete(SettingKeys.aiProvider)
            await repos.settings.delete(SettingKeys.aiModel)
        })
        return Result.ok({ connected: false })
    }
}
