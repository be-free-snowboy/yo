import { InvariantViolation } from '@yo/domain'
import { AsyncMutex } from './async-mutex'
import type { RunResult, SqlDatabase, SqlParams, SqlRow } from './sql-database'
import type { SqlDriver } from './sql-driver'
import {
    RootTransaction,
    SavepointTransaction,
    type TransactionBoundary,
} from './transaction-boundary'

/**
 * `SqlDatabase` over any `SqlDriver`, adding the two guarantees a single SQLite
 * connection needs under async code:
 *
 * 1. **Serialization.** Each level (the database itself, and every open transaction)
 *    runs its statements one at a time, in call order. While a transaction is open on
 *    a level, other statements on that level wait, so they can never leak into — or
 *    be rolled back with — someone else's transaction.
 * 2. **Nested transactions.** `transaction` on the database is `BEGIN IMMEDIATE …
 *    COMMIT`; on a transaction handle it is a SAVEPOINT. A thrown error rolls the
 *    level back and propagates. A handle cannot be used after its transaction ended.
 *
 * Statements issued on the *database* from inside its own transaction would wait for
 * that transaction forever: inside `transaction(work)`, always use the handle given
 * to `work`.
 */
export class SerializedDatabase implements SqlDatabase {
    private readonly mutex = new AsyncMutex()
    private closed = false

    constructor(
        protected readonly driver: SqlDriver,
        private readonly depth = 0
    ) {}

    exec(sql: string): Promise<void> {
        return this.serialize(() => this.driver.exec(sql))
    }

    run(sql: string, params: SqlParams = []): Promise<RunResult> {
        return this.serialize(() => this.driver.run(sql, params))
    }

    get<T extends object = SqlRow>(
        sql: string,
        params: SqlParams = []
    ): Promise<T | undefined> {
        return this.serialize(
            async () => (await this.driver.get(sql, params)) as T | undefined
        )
    }

    all<T extends object = SqlRow>(
        sql: string,
        params: SqlParams = []
    ): Promise<T[]> {
        return this.serialize(
            async () => (await this.driver.all(sql, params)) as T[]
        )
    }

    transaction<T>(work: (tx: SqlDatabase) => Promise<T>): Promise<T> {
        return this.serialize(async () => {
            const boundary = this.boundaryForChild()
            const scope = new SerializedDatabase(this.driver, this.depth + 1)
            await boundary.begin(this.driver)
            let value: T
            try {
                value = await work(scope)
                await scope.finish()
            } catch (error) {
                await scope.finish().catch(() => undefined)
                await this.rollbackQuietly(boundary)
                throw error
            }
            try {
                await boundary.commit(this.driver)
            } catch (error) {
                // e.g. a deferred foreign key violated at COMMIT: SQLite keeps the
                // transaction open, so it must be rolled back explicitly.
                await this.rollbackQuietly(boundary)
                throw error
            }
            return value
        })
    }

    /** Stops accepting statements, then waits for those already queued. */
    protected async finish(): Promise<void> {
        this.closed = true
        await this.mutex.lock(() => Promise.resolve())
    }

    private boundaryForChild(): TransactionBoundary {
        return this.depth === 0
            ? new RootTransaction()
            : new SavepointTransaction(`yo_sp_${this.depth}`)
    }

    private async rollbackQuietly(boundary: TransactionBoundary) {
        try {
            await boundary.rollback(this.driver)
        } catch {
            // SQLite may already have rolled back (e.g. SQLITE_FULL); the original
            // error is the one worth reporting.
        }
    }

    private serialize<T>(task: () => Promise<T>): Promise<T> {
        if (this.closed) {
            return Promise.reject(
                new InvariantViolation(
                    this.depth === 0
                        ? 'Database is closed'
                        : 'Transaction handle used after its transaction ended'
                )
            )
        }
        return this.mutex.lock(task)
    }
}
