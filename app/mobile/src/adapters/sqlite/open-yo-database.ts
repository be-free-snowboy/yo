import { Result, type DomainError } from '@yo/domain'
import {
    MigrationRunner,
    SerializedDatabase,
    YO_MIGRATIONS,
    type MigrationReport,
    type SqlDatabase,
} from '@yo/persistence'
import { openDatabaseAsync } from 'expo-sqlite'
import { ExpoSqliteDriver } from './expo-sqlite-driver'

/** File name of the device database (app sandbox, included in OS device backups). */
export const YO_DATABASE_NAME = 'yo.db'

export interface OpenedDatabase {
    readonly db: SqlDatabase
    readonly migration: MigrationReport
}

/**
 * Opens the device database and brings it to the current schema before anything else
 * touches it: connection pragmas, then every pending forward-only migration (ADR 0004).
 * A database written by a newer build is refused — never modified — and comes back as
 * `persistence.schema_too_new` for the start-up screen.
 */
export async function openYoDatabase(
    name: string = YO_DATABASE_NAME
): Promise<Result<OpenedDatabase, DomainError>> {
    const connection = await openDatabaseAsync(name)
    const db = new SerializedDatabase(new ExpoSqliteDriver(connection))
    const migrated = await new MigrationRunner(YO_MIGRATIONS).migrate(db)
    return migrated.ok
        ? Result.ok({ db, migration: migrated.value })
        : Result.err(migrated.error)
}
