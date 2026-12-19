/**
 * A value that is either a success (`Ok`) or an expected failure (`Err`).
 *
 * Expected failures (invalid input, missing data, rule violations) are values, not
 * exceptions, so callers must handle them and the type system shows where they can
 * occur. Exceptions remain reserved for programmer errors.
 */
export type Result<T, E> = Ok<T, E> | Err<T, E>

interface ResultMethods<T, E> {
    map<U>(fn: (value: T) => U): Result<U, E>
    mapErr<F>(fn: (error: E) => F): Result<T, F>
    flatMap<U, F>(fn: (value: T) => Result<U, F>): Result<U, E | F>
    unwrapOr(fallback: T): T
    /** Returns the value or throws; only for tests and proven-safe call sites. */
    unwrap(): T
    match<R>(handlers: { ok: (value: T) => R; err: (error: E) => R }): R
}

export class Ok<T, E> implements ResultMethods<T, E> {
    readonly ok = true as const
    constructor(readonly value: T) {}
    map<U>(fn: (value: T) => U): Result<U, E> {
        return new Ok(fn(this.value))
    }
    mapErr<F>(): Result<T, F> {
        return new Ok(this.value)
    }
    flatMap<U, F>(fn: (value: T) => Result<U, F>): Result<U, E | F> {
        return fn(this.value)
    }
    unwrapOr(): T {
        return this.value
    }
    unwrap(): T {
        return this.value
    }
    match<R>(handlers: { ok: (value: T) => R; err: (error: E) => R }): R {
        return handlers.ok(this.value)
    }
}

export class Err<T, E> implements ResultMethods<T, E> {
    readonly ok = false as const
    constructor(readonly error: E) {}
    map<U>(): Result<U, E> {
        return new Err(this.error)
    }
    mapErr<F>(fn: (error: E) => F): Result<T, F> {
        return new Err(fn(this.error))
    }
    flatMap<U, F>(): Result<U, E | F> {
        return new Err(this.error)
    }
    unwrapOr(fallback: T): T {
        return fallback
    }
    unwrap(): T {
        throw new UnwrapError(this.error)
    }
    match<R>(handlers: { ok: (value: T) => R; err: (error: E) => R }): R {
        return handlers.err(this.error)
    }
}

export class UnwrapError extends Error {
    constructor(override readonly cause: unknown) {
        super(`Called unwrap() on an Err: ${describe(cause)}`)
        this.name = 'UnwrapError'
    }
}

function describe(value: unknown): string {
    if (value instanceof Error) return `${value.name}: ${value.message}`
    try {
        return JSON.stringify(value)
    } catch {
        return String(value)
    }
}

export const Result = {
    ok<T, E = never>(value: T): Result<T, E> {
        return new Ok<T, E>(value)
    },
    err<E, T = never>(error: E): Result<T, E> {
        return new Err<T, E>(error)
    },
    /** Collects a list of results into one: the first error wins. */
    all<T, E>(results: readonly Result<T, E>[]): Result<T[], E> {
        const values: T[] = []
        for (const result of results) {
            if (!result.ok) return new Err<T[], E>(result.error)
            values.push(result.value)
        }
        return new Ok<T[], E>(values)
    },
    isOk<T, E>(result: Result<T, E>): result is Ok<T, E> {
        return result.ok
    },
} as const
