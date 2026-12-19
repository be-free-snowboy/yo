import { Result } from '@yo/domain'
import type {
    HttpClient,
    HttpRequest,
    HttpResponse,
    SecretStore,
} from '../ports'
import { kindForStatus } from './http-status'
import { parseJsonText } from './json-text'
import {
    LlmError,
    type LlmClient,
    type LlmCompletion,
    type LlmErrorKind,
    type LlmRequest,
} from './llm-client'
import type { RetryPolicy } from './retry-policy'

export interface HttpLlmClientDeps {
    readonly http: HttpClient
    readonly secrets: SecretStore
    readonly retry: RetryPolicy
}

export interface HttpLlmClientOptions {
    /** Model id; required because model names change faster than this code. */
    readonly model: string
    /** SecretStore key of the API key. */
    readonly secretKey?: string
    /** Per-attempt timeout (default 120 s). */
    readonly timeoutMs?: number
}

/** The model's answer extracted from a 2xx body, before JSON parsing. */
export type ExtractedAnswer =
    | { readonly ok: true; readonly text: string; readonly model: string }
    | { readonly ok: false; readonly kind: LlmErrorKind }

/**
 * Template for providers spoken to over the `HttpClient` port (Template Method):
 * read the key at call time → build the request → send with bounded retries → map the
 * status → let the provider extract its answer → parse JSON. Subclasses only describe
 * their wire format.
 */
export abstract class HttpLlmClient implements LlmClient {
    abstract readonly provider: string
    protected readonly model: string
    private readonly secretKey: string
    protected readonly timeoutMs: number

    protected constructor(
        private readonly deps: HttpLlmClientDeps,
        options: HttpLlmClientOptions,
        defaultSecretKey: string
    ) {
        this.model = options.model
        this.secretKey = options.secretKey ?? defaultSecretKey
        this.timeoutMs = options.timeoutMs ?? 120_000
    }

    async complete(
        request: LlmRequest
    ): Promise<Result<LlmCompletion, LlmError>> {
        let apiKey: string | undefined
        try {
            apiKey = await this.deps.secrets.get(this.secretKey)
        } catch {
            return this.fail('unavailable')
        }
        if (!apiKey) return this.fail('auth')

        const httpRequest = this.buildRequest(request, apiKey)
        const outcome = await this.deps.retry.run(() =>
            this.deps.http.request(httpRequest)
        )
        if (!outcome.ok) return this.fail(outcome.error.kind)
        const response = outcome.value
        if (response.status < 200 || response.status > 299)
            return this.fail(this.classifyFailure(response), response.status)

        let body: unknown
        try {
            body = JSON.parse(response.text) as unknown
        } catch {
            return this.fail('invalid_response', response.status)
        }
        const answer = this.extract(body)
        if (!answer.ok) return this.fail(answer.kind, response.status)
        const parsed = parseJsonText(answer.text)
        if (!parsed.ok) return this.fail('invalid_response', response.status)
        return Result.ok(
            Object.freeze({ json: parsed.value, model: answer.model })
        )
    }

    /** The provider's request for one completion. The key goes only into headers. */
    protected abstract buildRequest(
        request: LlmRequest,
        apiKey: string
    ): HttpRequest

    /** Pulls the answer text (or a refusal / truncation) out of a 2xx body. */
    protected abstract extract(body: unknown): ExtractedAnswer

    /** Error kind for a non-2xx response; providers may refine it from the body. */
    protected classifyFailure(response: HttpResponse): LlmErrorKind {
        return kindForStatus(response.status)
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
