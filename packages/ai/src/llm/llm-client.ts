import { DomainError, type Result } from '@yo/domain'

/** A JSON Schema object (draft 2020-12 subset accepted by every provider). */
export type JsonSchema = Readonly<Record<string, unknown>>

export interface LlmRequest {
    readonly system: string
    readonly user: string
    /** The answer must conform to this schema (provider-side structured output). */
    readonly schema: JsonSchema
    /** Identifier some providers require for the schema (letters, digits, `_`, `-`). */
    readonly schemaName: string
    readonly maxTokens: number
}

export interface LlmCompletion {
    /** The parsed JSON answer. Untrusted: it still goes through the sanitizer. */
    readonly json: unknown
    /** The model that actually answered (may differ from the requested one). */
    readonly model: string
}

export type LlmErrorKind =
    | 'auth'
    | 'rate_limited'
    | 'refused'
    | 'invalid_response'
    | 'network'
    | 'timeout'
    | 'unavailable'

const MESSAGES: Readonly<Record<LlmErrorKind, string>> = {
    auth: 'The provider rejected the credentials or no key is stored',
    rate_limited: 'The provider rate-limited the request',
    refused: 'The model declined to answer',
    invalid_response:
        'The provider answered with something that is not the requested JSON',
    network: 'The provider could not be reached',
    timeout: 'The request to the provider timed out',
    unavailable: 'The provider could not serve the request',
}

/**
 * Why a completion failed. Messages are fixed, developer-facing strings: they never
 * contain the API key, the prompt or the provider's own error text.
 */
export class LlmError extends DomainError {
    constructor(
        readonly kind: LlmErrorKind,
        details: { readonly status?: number; readonly provider?: string } = {}
    ) {
        super(`llm.${kind}`, MESSAGES[kind], Object.freeze({ ...details }))
    }

    get status(): number | undefined {
        const status = this.details?.['status']
        return typeof status === 'number' ? status : undefined
    }
}

/** One structured completion. Implementations never throw; failures are values. */
export interface LlmClient {
    readonly provider: string
    complete(request: LlmRequest): Promise<Result<LlmCompletion, LlmError>>
}
