import Anthropic, {
    APIConnectionError,
    APIConnectionTimeoutError,
    APIError,
    AuthenticationError,
    InternalServerError,
    PermissionDeniedError,
    RateLimitError,
    type ClientOptions,
} from '@anthropic-ai/sdk'
import { Result } from '@yo/domain'
import type { SecretStore } from '../ports'
import { parseJsonText } from '../llm/json-text'
import {
    LlmError,
    type LlmClient,
    type LlmCompletion,
    type LlmErrorKind,
    type LlmRequest,
} from '../llm/llm-client'

export const ANTHROPIC_SECRET_KEY = 'anthropic.api_key'
export const ANTHROPIC_DEFAULT_MODEL = 'claude-opus-5-5'
/** Server-side refusal fallback; the scalar `"default"` form needs this beta. */
export const ANTHROPIC_FALLBACK_BETA = 'server-side-fallback-2026-07-01'

/** The `fetch` the SDK uses; the app passes the platform's, tests a fake. */
export type SdkFetch = NonNullable<ClientOptions['fetch']>

export interface AnthropicLlmClientOptions {
    readonly secrets: SecretStore
    readonly fetch: SdkFetch
    /** Defaults to `claude-opus-5-5`; the user may pick another in settings. */
    readonly model?: string
    readonly secretKey?: string
    /** Per-attempt timeout in ms (default 180 s). */
    readonly timeoutMs?: number
    /** SDK retries on 408/409/429/5xx/connection errors (SDK default 2 when omitted). */
    readonly maxRetries?: number
}

/**
 * Anthropic Messages API through the official SDK (`@anthropic-ai/sdk`).
 *
 * - `fetch` is injected, so this package never touches a global `fetch`.
 * - The key is read from the SecretStore on every call and only handed to the SDK.
 * - Request: beta Messages with server-side refusal fallback (`fallbacks: "default"`),
 *   `output_config.effort: "medium"` and a JSON-schema output format. No `thinking`
 *   (adaptive thinking is the model default), no sampling parameters, no prefill.
 * - Retries are the SDK's own (`maxRetries`); no second retry loop wraps it.
 * - `dangerouslyAllowBrowser` is not set: the SDK's browser check needs
 *   `window.document`, which React Native does not define, so the app does not trip it.
 *   (Were it ever needed, the key is the user's own — BYOK — and stays on their device.)
 */
export class AnthropicLlmClient implements LlmClient {
    readonly provider = 'anthropic'
    private readonly model: string
    private readonly secretKey: string

    constructor(private readonly options: AnthropicLlmClientOptions) {
        this.model = options.model ?? ANTHROPIC_DEFAULT_MODEL
        this.secretKey = options.secretKey ?? ANTHROPIC_SECRET_KEY
    }

    async complete(
        request: LlmRequest
    ): Promise<Result<LlmCompletion, LlmError>> {
        let apiKey: string | undefined
        try {
            apiKey = await this.options.secrets.get(this.secretKey)
        } catch {
            return this.fail('unavailable')
        }
        if (!apiKey) return this.fail('auth')

        try {
            const client = new Anthropic({
                apiKey,
                fetch: this.options.fetch,
                baseURL: 'https://api.anthropic.com',
                timeout: this.options.timeoutMs ?? 180_000,
                logLevel: 'off',
                ...(this.options.maxRetries !== undefined
                    ? { maxRetries: this.options.maxRetries }
                    : {}),
            })
            const response = await client.beta.messages.create({
                model: this.model,
                max_tokens: request.maxTokens,
                betas: [ANTHROPIC_FALLBACK_BETA],
                fallbacks: 'default',
                output_config: {
                    effort: 'medium',
                    format: {
                        type: 'json_schema',
                        schema: { ...request.schema },
                    },
                },
                system: request.system,
                messages: [{ role: 'user', content: request.user }],
            })
            if (response.stop_reason === 'refusal') return this.fail('refused')
            if (response.stop_reason === 'max_tokens')
                return this.fail('invalid_response')
            const block = response.content.find((b) => b.type === 'text')
            if (!block || block.type !== 'text')
                return this.fail('invalid_response')
            const parsed = parseJsonText(block.text)
            if (!parsed.ok) return this.fail('invalid_response')
            return Result.ok(
                Object.freeze({ json: parsed.value, model: response.model })
            )
        } catch (error) {
            return this.fail(...classify(error))
        }
    }

    private fail(
        kind: LlmErrorKind,
        status?: number
    ): Result<LlmCompletion, LlmError> {
        return Result.err(
            new LlmError(kind, {
                provider: this.provider,
                ...(status !== undefined ? { status } : {}),
            })
        )
    }
}

/** Maps the SDK's typed errors (most specific first); never looks at message text. */
function classify(error: unknown): [LlmErrorKind, number?] {
    if (
        error instanceof AuthenticationError ||
        error instanceof PermissionDeniedError
    )
        return ['auth', error.status]
    if (error instanceof RateLimitError) return ['rate_limited', error.status]
    // Timeout first: it is a subclass of APIConnectionError.
    if (error instanceof APIConnectionTimeoutError) return ['timeout']
    if (error instanceof APIConnectionError) return ['network']
    if (error instanceof InternalServerError)
        return ['unavailable', error.status]
    if (error instanceof APIError)
        return error.status === undefined
            ? ['unavailable']
            : ['unavailable', error.status]
    return ['unavailable']
}
