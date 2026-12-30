import type { SqlDriver } from './sql-driver'

/** How a transaction level starts, commits and rolls back (Strategy). */
export interface TransactionBoundary {
    begin(driver: SqlDriver): Promise<void>
    commit(driver: SqlDriver): Promise<void>
    rollback(driver: SqlDriver): Promise<void>
}

/**
 * The outermost transaction. `BEGIN IMMEDIATE` takes the write lock up front so a
 * read-then-write transaction can never fail half-way with SQLITE_BUSY.
 */
export class RootTransaction implements TransactionBoundary {
    begin(driver: SqlDriver): Promise<void> {
        return driver.exec('BEGIN IMMEDIATE')
    }
    commit(driver: SqlDriver): Promise<void> {
        return driver.exec('COMMIT')
    }
    rollback(driver: SqlDriver): Promise<void> {
        return driver.exec('ROLLBACK')
    }
}

/** A nested transaction: a named SAVEPOINT inside the enclosing one. */
export class SavepointTransaction implements TransactionBoundary {
    constructor(private readonly name: string) {
        if (!/^[a-z_][a-z0-9_]*$/.test(name))
            throw new RangeError(`Invalid savepoint name "${name}"`)
    }
    begin(driver: SqlDriver): Promise<void> {
        return driver.exec(`SAVEPOINT ${this.name}`)
    }
    commit(driver: SqlDriver): Promise<void> {
        return driver.exec(`RELEASE ${this.name}`)
    }
    async rollback(driver: SqlDriver): Promise<void> {
        await driver.exec(`ROLLBACK TO ${this.name}`)
        await driver.exec(`RELEASE ${this.name}`)
    }
}
