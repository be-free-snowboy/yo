import { Result, invariant } from '@yo/domain'
import {
    HttpTransportError,
    type Clock,
    type HttpResponse,
    type RandomSource,
    type Sleeper,
} from '../ports'
import { isRetryableStatus, parseRetryAfter } from './http-status'

export interface RetryPolicyOptions {
    /** Total attempts including the first one (default 3, at most 3). */
    readonly maxAttempts?: number
    /** Backoff cap before jitter for the first retry (default 500 ms); doubles each retry. */
    readonly baseDelayMs?: number
    /** Upper bound of one backoff window (default 8 s). */
    readonly maxDelayMs?: number
    /** A `Retry-After` longer than this is not waited for: the call gives up (default 20 s). */
    readonly maxRetryAfterMs?: number
}

export interface RetryPorts {
    readonly sleeper: Sleeper
    readonly random: RandomSource
    readonly clock: Clock
}

/** What the last attempt produced: an HTTP response (any status) or a transport failure. */
export type AttemptOutcome = Result<HttpResponse, HttpTransportError>

const MAX_ATTEMPTS = 3

/**
 * Bounded retries for the HttpClient-based providers: at most three attempts,
 * exponential backoff with full jitter (`delay = random(0, min(cap, base·2^n))`), and a
 * server's `Retry-After` honoured when present. Only 408/429/5xx and network failures or
 * timeouts are retried; every other status is returned at once.
 */
export class RetryPolicy {
    private readonly maxAttempts: number
    private readonly baseDelayMs: number
    private readonly maxDelayMs: number
    private readonly maxRetryAfterMs: number

    constructor(
        private readonly ports: RetryPorts,
        options: RetryPolicyOptions = {}
    ) {
        this.maxAttempts = options.maxAttempts ?? MAX_ATTEMPTS
        this.baseDelayMs = options.baseDelayMs ?? 500
        this.maxDelayMs = options.maxDelayMs ?? 8000
        this.maxRetryAfterMs = options.maxRetryAfterMs ?? 20_000
        invariant(
            Number.isInteger(this.maxAttempts) &&
                this.maxAttempts >= 1 &&
                this.maxAttempts <= MAX_ATTEMPTS,
            `maxAttempts must be an integer in 1..${MAX_ATTEMPTS}`
        )
        invariant(
            this.baseDelayMs >= 0 &&
                this.maxDelayMs >= this.baseDelayMs &&
                this.maxRetryAfterMs >= 0,
            'Retry delays must be non-negative and maxDelayMs ≥ baseDelayMs'
        )
    }

    /** Runs `attempt` until it succeeds, fails permanently or the attempts run out. */
    async run(attempt: () => Promise<HttpResponse>): Promise<AttemptOutcome> {
        let outcome: AttemptOutcome = Result.err(
            new HttpTransportError('network')
        )
        for (let n = 0; n < this.maxAttempts; n += 1) {
            outcome = await this.once(attempt)
            if (n === this.maxAttempts - 1) break
            const wait = this.waitBeforeRetry(outcome, n)
            if (wait === undefined) break
            await this.ports.sleeper.sleep(wait)
        }
        return outcome
    }

    /** Milliseconds to wait before retry number `n + 1`, or `undefined` to stop. */
    private waitBeforeRetry(
        outcome: AttemptOutcome,
        n: number
    ): number | undefined {
        if (!outcome.ok) return this.backoff(n)
        const { status, headers } = outcome.value
        if (!isRetryableStatus(status)) return undefined
        const retryAfter = parseRetryAfter(
            headers['retry-after'],
            this.ports.clock
        )
        if (retryAfter === undefined) return this.backoff(n)
        return retryAfter <= this.maxRetryAfterMs ? retryAfter : undefined
    }

    private backoff(n: number): number {
        const window = Math.min(this.maxDelayMs, this.baseDelayMs * 2 ** n)
        return Math.floor(this.unitRandom() * window)
    }

    /** A uniform number in [0, 1) from 32 random bits. */
    private unitRandom(): number {
        const bytes = this.ports.random.bytes(4)
        let value = 0
        for (let i = 0; i < 4; i += 1) value = value * 256 + (bytes[i] ?? 0)
        return value / 2 ** 32
    }

    private async once(
        attempt: () => Promise<HttpResponse>
    ): Promise<AttemptOutcome> {
        try {
            return Result.ok(await attempt())
        } catch (error) {
            return Result.err(
                error instanceof HttpTransportError
                    ? error
                    : new HttpTransportError('network')
            )
        }
    }
}
