import type { SqlDatabase } from '../sql/sql-database'

/**
 * One forward-only schema step from `version - 1` to `version`. Runs inside a
 * transaction that also bumps `PRAGMA user_version`; it must not commit, roll back or
 * change connection-level pragmas itself. Released migrations are never edited —
 * fixes ship as a new migration.
 */
export interface Migration {
    readonly version: number
    readonly description: string
    up(tx: SqlDatabase): Promise<void>
}

/** A migration made of plain SQL statements, executed in order. */
export class SqlScriptMigration implements Migration {
    constructor(
        readonly version: number,
        readonly description: string,
        private readonly statements: readonly string[]
    ) {}

    async up(tx: SqlDatabase): Promise<void> {
        for (const statement of this.statements) await tx.exec(statement)
    }
}
