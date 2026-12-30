import type { DomainError, Result } from '@yo/domain'

/** Every expected failure of a use case is a `DomainError` value (never an exception). */
export type Outcome<T> = Promise<Result<T, DomainError>>

/** One user intent. Screens call exactly one use case per intent. */
export interface UseCase<Input, Output> {
    execute(input: Input): Outcome<Output>
}
