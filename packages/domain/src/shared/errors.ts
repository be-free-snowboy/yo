/**
 * Base class for expected, domain-level failures. `code` is stable and machine
 * readable (used by the UI to pick a message and by tests to assert); `message` is
 * for developers.
 */
export class DomainError extends Error {
    constructor(
        readonly code: string,
        message: string,
        readonly details?: Readonly<Record<string, unknown>>
    ) {
        super(message)
        this.name = new.target.name
    }
}

/** A value object or entity rejected its input. */
export class ValidationError extends DomainError {
    constructor(
        code: string,
        message: string,
        details?: Readonly<Record<string, unknown>>
    ) {
        super(code, message, details)
    }
}

/** Thrown (not returned) when a precondition that callers must guarantee is broken. */
export class InvariantViolation extends Error {
    constructor(message: string) {
        super(message)
        this.name = 'InvariantViolation'
    }
}

/** Asserts a programmer-guaranteed precondition. */
export function invariant(
    condition: unknown,
    message: string
): asserts condition {
    if (!condition) throw new InvariantViolation(message)
}
