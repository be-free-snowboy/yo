import type { DomainError, Result } from '@yo/domain'
import { unexpectedError } from '../copy/error-copy'

/** What a screen needs to show a failure: the stable code and the developer message. */
export type ShownError = Pick<DomainError, 'code' | 'message'>

export type Settled<T> =
    | { readonly ok: true; readonly value: T }
    | { readonly ok: false; readonly error: ShownError }

/**
 * Runs a use case: an `Err` stays a value, and a thrown exception (a bug, a platform
 * failure) becomes one too, so no screen can crash on an unexpected rejection.
 */
export async function settle<T>(
    run: () => Promise<Result<T, DomainError>>
): Promise<Settled<T>> {
    try {
        const result = await run()
        return result.ok
            ? { ok: true, value: result.value }
            : { ok: false, error: result.error }
    } catch (cause) {
        return { ok: false, error: unexpectedError(cause) }
    }
}
