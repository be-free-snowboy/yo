/**
 * Ports through which `@yo/ai` reaches the outside world. The package itself is pure
 * (YO_ARCHITECTURE §1.1 rule 2): time, randomness, sleeping, hashing, HTTP and secrets
 * are all supplied by the composition root (device adapters) or by test fakes.
 */

export type HttpMethod = 'GET' | 'POST'

export interface HttpRequest {
    readonly method: HttpMethod
    readonly url: string
    readonly headers: Readonly<Record<string, string>>
    readonly body?: string
    /** The adapter aborts the request and rejects with a `timeout` error after this. */
    readonly timeoutMs: number
}

export interface HttpResponse {
    readonly status: number
    /** Header names in lower case. */
    readonly headers: Readonly<Record<string, string>>
    readonly text: string
}

export type HttpTransportFailure = 'network' | 'timeout'

/**
 * The only error an `HttpClient` may reject with: the request never produced an HTTP
 * response. Any HTTP status, including 4xx/5xx, resolves normally.
 */
export class HttpTransportError extends Error {
    constructor(
        readonly kind: HttpTransportFailure,
        message: string = kind === 'timeout'
            ? 'The request timed out'
            : 'The network request failed'
    ) {
        super(message)
        this.name = 'HttpTransportError'
    }
}

/** Plain HTTP transport. Resolves for every HTTP status; rejects with `HttpTransportError`. */
export interface HttpClient {
    request(request: HttpRequest): Promise<HttpResponse>
}

/**
 * OS secure storage (Keychain / Keystore). Keys never leave it except for the request
 * that needs them, and are never written to backups (invariant 1).
 */
export interface SecretStore {
    get(key: string): Promise<string | undefined>
    set(key: string, value: string): Promise<void>
    delete(key: string): Promise<void>
}

/** Wall-clock time. `@yo/domain`'s `Clock` satisfies this narrower port. */
export interface Clock {
    /** Milliseconds since the Unix epoch. */
    now(): number
}

/** Cryptographically secure random bytes (PKCE verifiers, OAuth state, retry jitter). */
export interface RandomSource {
    bytes(length: number): Uint8Array
}

/** Waits; the adapter uses a platform timer, tests resolve immediately and record. */
export interface Sleeper {
    sleep(ms: number): Promise<void>
}

/** SHA-256 (PKCE S256 challenge). */
export interface Sha256 {
    digest(bytes: Uint8Array): Promise<Uint8Array>
}
