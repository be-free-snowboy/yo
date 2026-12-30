import type { DatabaseSync, SQLInputValue } from 'node:sqlite'
import type { RunResult, SqlParams, SqlRow } from '../sql/sql-database'
import type { SqlDriver } from '../sql/sql-driver'

/** `SqlDriver` over a synchronous `node:sqlite` connection. */
export class NodeSqliteDriver implements SqlDriver {
    constructor(private readonly connection: DatabaseSync) {}

    exec(sql: string): Promise<void> {
        return this.attempt(() => {
            this.connection.exec(sql)
        })
    }

    run(sql: string, params: SqlParams): Promise<RunResult> {
        return this.attempt(() => {
            const result = this.connection
                .prepare(sql)
                .run(...(params as SQLInputValue[]))
            return {
                changes: Number(result.changes),
                lastInsertRowId: Number(result.lastInsertRowid),
            }
        })
    }

    get(sql: string, params: SqlParams): Promise<SqlRow | undefined> {
        return this.attempt(
            () =>
                this.connection
                    .prepare(sql)
                    .get(...(params as SQLInputValue[])) as SqlRow | undefined
        )
    }

    all(sql: string, params: SqlParams): Promise<SqlRow[]> {
        return this.attempt(
            () =>
                this.connection
                    .prepare(sql)
                    .all(...(params as SQLInputValue[])) as SqlRow[]
        )
    }

    close(): void {
        this.connection.close()
    }

    /** Turns synchronous throws into rejections, like the device driver. */
    private attempt<T>(operation: () => T): Promise<T> {
        try {
            return Promise.resolve(operation())
        } catch (error) {
            return Promise.reject(error)
        }
    }
}
