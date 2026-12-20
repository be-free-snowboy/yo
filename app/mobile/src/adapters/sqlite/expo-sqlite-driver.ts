import type { RunResult, SqlDriver, SqlParams, SqlRow } from '@yo/persistence'
import type { SQLiteBindValue, SQLiteDatabase } from 'expo-sqlite'

/**
 * The narrow slice of an expo-sqlite connection the driver uses (ISP: tests pass a
 * recording double instead of a native database).
 */
export type ExpoSqliteConnection = Pick<
    SQLiteDatabase,
    'execAsync' | 'runAsync' | 'getFirstAsync' | 'getAllAsync'
>

/**
 * `SqlDriver` over one expo-sqlite connection: raw statements only. Ordering and nested
 * transactions come from `SerializedDatabase` (YO_ARCHITECTURE §9), so the device
 * database has exactly the semantics the `node:sqlite` test database has.
 */
export class ExpoSqliteDriver implements SqlDriver {
    constructor(private readonly connection: ExpoSqliteConnection) {}

    exec(sql: string): Promise<void> {
        return this.connection.execAsync(sql)
    }

    async run(sql: string, params: SqlParams): Promise<RunResult> {
        const result = await this.connection.runAsync(sql, bind(params))
        return {
            changes: result.changes,
            lastInsertRowId: result.lastInsertRowId,
        }
    }

    async get(sql: string, params: SqlParams): Promise<SqlRow | undefined> {
        const row = await this.connection.getFirstAsync<SqlRow>(
            sql,
            bind(params)
        )
        return row ?? undefined
    }

    all(sql: string, params: SqlParams): Promise<SqlRow[]> {
        return this.connection.getAllAsync<SqlRow>(sql, bind(params))
    }
}

/** `SqlValue` is a subset of expo-sqlite's bind values; copy to a mutable array. */
const bind = (params: SqlParams): SQLiteBindValue[] => [...params]
