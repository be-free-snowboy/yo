import {
    ManualClock,
    createTestApplication,
    type TestApplicationOptions,
} from '@yo/application/testing'
import { SqliteBackupStore } from '../../backup'
import { NodeSqliteDatabase } from '../../node'
import { createRepositories, SqliteUnitOfWork } from '../../repositories'
import { MigrationRunner, YO_MIGRATIONS } from '../../schema'

export async function openDatabase(): Promise<NodeSqliteDatabase> {
    const db = NodeSqliteDatabase.open(':memory:')
    ;(await new MigrationRunner(YO_MIGRATIONS).migrate(db)).unwrap()
    return db
}

/** The application over a real SQLite database (`node:sqlite`), devices faked. */
export function sqliteApplication(
    db: NodeSqliteDatabase,
    options: Omit<TestApplicationOptions, 'storage' | 'backupStore'> = {}
) {
    const clock = options.clock ?? ManualClock.at('2026-12-18', '09:00')
    return createTestApplication({
        ...options,
        clock,
        storage: {
            repos: createRepositories(db),
            uow: new SqliteUnitOfWork(db),
        },
        backupStore: new SqliteBackupStore(db, clock),
    })
}
