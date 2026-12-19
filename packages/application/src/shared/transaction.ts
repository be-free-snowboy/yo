import type { DomainError, Result } from '@yo/domain'
import type { Repositories, UnitOfWork } from '../ports/repositories'

/** Carries an `Err` out of a unit of work so its writes are rolled back. */
class Rollback extends Error {
    constructor(readonly result: Result<never, DomainError>) {
        super('rollback')
    }
}

/**
 * Runs `work` in one transaction and keeps errors as values: an `Err` returned by
 * `work` rolls back every write made so far and is returned unchanged; an `Ok` commits.
 * Exceptions (programmer errors, storage failures) propagate after the rollback.
 */
export async function transact<T>(
    uow: UnitOfWork,
    work: (repos: Repositories) => Promise<Result<T, DomainError>>
): Promise<Result<T, DomainError>> {
    try {
        return await uow.run(async (repos) => {
            const result = await work(repos)
            if (!result.ok)
                throw new Rollback(result as Result<never, DomainError>)
            return result
        })
    } catch (error) {
        if (error instanceof Rollback) return error.result
        throw error
    }
}
