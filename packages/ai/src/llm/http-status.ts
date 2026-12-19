import type { Clock } from '../ports'
import type { LlmErrorKind } from './llm-client'

/** Statuses worth another attempt: rate limits and server-side failures. */
export function isRetryableStatus(status: number): boolean {
    return status === 408 || status === 429 || (status >= 500 && status <= 599)
}

/** Maps a non-2xx HTTP status to the error kind the planning service understands. */
export function kindForStatus(status: number): LlmErrorKind {
    if (status === 401 || status === 403) return 'auth'
    if (status === 429) return 'rate_limited'
    if (status === 408) return 'timeout'
    return 'unavailable'
}

/**
 * Parses `Retry-After` (RFC 9110 §10.2.3): delta-seconds or an HTTP-date. Returns the
 * wait in milliseconds (never negative), or `undefined` when absent or unparseable.
 */
export function parseRetryAfter(
    value: string | undefined,
    clock: Clock
): number | undefined {
    if (value === undefined) return undefined
    const trimmed = value.trim()
    if (/^\d+$/.test(trimmed)) return Number(trimmed) * 1000
    const at = Date.parse(trimmed)
    if (Number.isNaN(at)) return undefined
    return Math.max(0, at - clock.now())
}
