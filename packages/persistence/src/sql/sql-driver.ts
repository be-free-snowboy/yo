import type { RunResult, SqlParams, SqlRow } from './sql-database'

/**
 * The raw statement primitives of one SQLite connection, with no transaction or
 * concurrency semantics. A platform adapter implements only this (a few lines over
 * `node:sqlite` or expo-sqlite's `execAsync`/`runAsync`/`getFirstAsync`/
 * `getAllAsync`); `SerializedDatabase` adds ordering and nested transactions.
 */
export interface SqlDriver {
    exec(sql: string): Promise<void>
    run(sql: string, params: SqlParams): Promise<RunResult>
    get(sql: string, params: SqlParams): Promise<SqlRow | undefined>
    all(sql: string, params: SqlParams): Promise<SqlRow[]>
}
