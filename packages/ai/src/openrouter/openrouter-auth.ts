import { DomainError, Result } from '@yo/domain'
import type { HttpClient, SecretStore } from '../ports'
import { HttpTransportError } from '../ports'
import { Json } from '../llm/json-text'
import { OPENROUTER_SECRET_KEY } from '../providers/openrouter'
import type { Pkce } from './pkce'

const AUTHORIZE_URL = 'https://openrouter.ai/auth'
const EXCHANGE_URL = 'https://openrouter.ai/api/v1/auth/keys'
const PENDING_KEY = 'openrouter.pkce_pending'

export type OpenRouterAuthErrorKind =
    | 'no_pending_sign_in'
    | 'state_mismatch'
    | 'code_rejected'
    | 'network'
    | 'timeout'
    | 'unavailable'
    | 'invalid_response'
    | 'storage'

/** Why connecting OpenRouter failed. The message never contains a code or a key. */
export class OpenRouterAuthError extends DomainError {
    constructor(
        readonly kind: OpenRouterAuthErrorKind,
        status?: number
    ) {
        super(
            `openrouter_auth.${kind}`,
            `OpenRouter sign-in failed: ${kind}`,
            status !== undefined ? { status } : undefined
        )
    }
}

export interface OpenRouterAuthStart {
    /** Open this in the system browser / auth session. */
    readonly authorizeUrl: string
    readonly state: string
}

export interface OpenRouterAuthOptions {
    /** Deep link the browser returns to, e.g. `yo://openrouter-callback`. */
    readonly callbackUrl: string
    readonly secretKey?: string
    readonly timeoutMs?: number
}

/**
 * "Connect OpenRouter" by OAuth PKCE (S256) — the user signs in, no key is copied.
 *
 * Checked against https://openrouter.ai/docs/guides/overview/auth/oauth (2026-12-19):
 * authorize at `https://openrouter.ai/auth?callback_url=…&code_challenge=…&
 * code_challenge_method=S256[&state=…]`; the browser returns to the callback with
 * `?code=…` (single use, 10 minutes); exchange with `POST /api/v1/auth/keys`
 * `{code, code_verifier, code_challenge_method: 'S256'}` → `{key}`.
 *
 * The verifier and state survive an app restart in the SecretStore between `start` and
 * `complete`. The exchange is not retried: an authorization code is single-use.
 */
export class OpenRouterAuth {
    private readonly secretKey: string
    private readonly timeoutMs: number

    constructor(
        private readonly deps: {
            readonly http: HttpClient
            readonly secrets: SecretStore
            readonly pkce: Pkce
        },
        private readonly options: OpenRouterAuthOptions
    ) {
        this.secretKey = options.secretKey ?? OPENROUTER_SECRET_KEY
        this.timeoutMs = options.timeoutMs ?? 30_000
    }

    async start(): Promise<Result<OpenRouterAuthStart, OpenRouterAuthError>> {
        const verifier = this.deps.pkce.createVerifier()
        const state = this.deps.pkce.createState()
        const challenge = await this.deps.pkce.challenge(verifier)
        try {
            await this.deps.secrets.set(
                PENDING_KEY,
                JSON.stringify({ verifier, state })
            )
        } catch {
            return Result.err(new OpenRouterAuthError('storage'))
        }
        const query = [
            ['callback_url', this.options.callbackUrl],
            ['code_challenge', challenge],
            ['code_challenge_method', 'S256'],
            ['state', state],
        ]
            .map(([k, v]) => `${k}=${encodeURIComponent(v ?? '')}`)
            .join('&')
        return Result.ok(
            Object.freeze({ authorizeUrl: `${AUTHORIZE_URL}?${query}`, state })
        )
    }

    /**
     * Finishes the sign-in with the `code` (and `state`, when the callback carried one)
     * from the callback URL, and stores the key. The pending verifier is always cleared.
     */
    async complete(callback: {
        readonly code: string
        readonly state?: string
    }): Promise<Result<void, OpenRouterAuthError>> {
        const pending = await this.takePending()
        if (!pending)
            return Result.err(new OpenRouterAuthError('no_pending_sign_in'))
        if (callback.state !== undefined && callback.state !== pending.state)
            return Result.err(new OpenRouterAuthError('state_mismatch'))

        let status: number
        let text: string
        try {
            const response = await this.deps.http.request({
                method: 'POST',
                url: EXCHANGE_URL,
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({
                    code: callback.code,
                    code_verifier: pending.verifier,
                    code_challenge_method: 'S256',
                }),
                timeoutMs: this.timeoutMs,
            })
            status = response.status
            text = response.text
        } catch (error) {
            return Result.err(
                new OpenRouterAuthError(
                    error instanceof HttpTransportError &&
                        error.kind === 'timeout'
                        ? 'timeout'
                        : 'network'
                )
            )
        }
        if (status === 400 || status === 403)
            return Result.err(new OpenRouterAuthError('code_rejected', status))
        if (status < 200 || status > 299)
            return Result.err(new OpenRouterAuthError('unavailable', status))
        let key: string | undefined
        try {
            const body = JSON.parse(text) as unknown
            key = Json.isObject(body) ? Json.string(body['key']) : undefined
        } catch {
            key = undefined
        }
        if (!key) return Result.err(new OpenRouterAuthError('invalid_response'))
        try {
            await this.deps.secrets.set(this.secretKey, key)
        } catch {
            return Result.err(new OpenRouterAuthError('storage'))
        }
        return Result.ok(undefined)
    }

    /** Disconnects: removes the stored key. */
    async disconnect(): Promise<Result<void, OpenRouterAuthError>> {
        try {
            await this.deps.secrets.delete(this.secretKey)
            return Result.ok(undefined)
        } catch {
            return Result.err(new OpenRouterAuthError('storage'))
        }
    }

    private async takePending(): Promise<
        { verifier: string; state: string } | undefined
    > {
        let raw: string | undefined
        try {
            raw = await this.deps.secrets.get(PENDING_KEY)
            await this.deps.secrets.delete(PENDING_KEY)
        } catch {
            return undefined
        }
        if (!raw) return undefined
        try {
            const value = JSON.parse(raw) as unknown
            if (!Json.isObject(value)) return undefined
            const verifier = Json.string(value['verifier'])
            const state = Json.string(value['state'])
            return verifier && state ? { verifier, state } : undefined
        } catch {
            return undefined
        }
    }
}
