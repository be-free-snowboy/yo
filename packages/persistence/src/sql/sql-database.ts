/** A value SQLite can bind or return without conversion. */
export type SqlValue = string | number | null | Uint8Array

/** Positional parameters for `?` placeholders. */
export type SqlParams = readonly SqlValue[]

/** A result row: column name → value. */
export type SqlRow = Readonly<Record<string, SqlValue>>

export interface RunResult {
    /** Rows inserted, updated or deleted by the statement. */
    readonly changes: number
    readonly lastInsertRowId: number
}

/**
 * The narrow SQL port the persistence layer is written against. Implemented over
 * `node:sqlite` (tests, tooling) and `expo-sqlite` (device) — see `SerializedDatabase`
 * for the shared transaction semantics.
 *
 * `transaction` runs `work` atomically and hands it a handle bound to the
 * transaction: every statement of the transaction must go through that handle.
 * Calling `transaction` on the handle nests (SQLite SAVEPOINT); a nested failure
 * rolls back only its own savepoint unless the error propagates further.
 */
export interface SqlDatabase {
    exec(sql: string): Promise<void>
    run(sql: string, params?: SqlParams): Promise<RunResult>
    get<T extends object = SqlRow>(
        sql: string,
        params?: SqlParams
    ): Promise<T | undefined>
    all<T extends object = SqlRow>(
        sql: string,
        params?: SqlParams
    ): Promise<T[]>
    transaction<T>(work: (tx: SqlDatabase) => Promise<T>): Promise<T>
}
