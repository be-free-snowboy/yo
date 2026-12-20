import type { SqlDatabase } from '../sql/sql-database'

/**
 * Per-connection settings every Yo connection needs. SQLite forgets them when the
 * connection closes and refuses to change them inside a transaction, so they are
 * applied right after opening, before any migration.
 */
export class ConnectionPragmas {
    async apply(db: SqlDatabase): Promise<void> {
        // Referential integrity is off by default in SQLite.
        await db.exec('PRAGMA foreign_keys = ON')
        // Write-ahead logging: readers never block the writer and a crash mid-write
        // cannot corrupt the main file. In-memory databases answer 'memory'.
        await db.get('PRAGMA journal_mode = WAL')
    }
}
