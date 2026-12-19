import type { BackupRestoreSummary, BackupStore } from '@yo/application'
import {
    ManualClock,
    createTestApplication,
    type TestApplicationOptions,
} from '@yo/application/testing'
import { Result, type Clock, type DomainError } from '@yo/domain'
import { BackupExporter, BackupImporter, BackupSerializer } from '../../backup'
import { NodeSqliteDatabase } from '../../node'
import { createRepositories, SqliteUnitOfWork } from '../../repositories'
import { MigrationRunner, YO_MIGRATIONS } from '../../schema'

/**
 * The application's `BackupStore` port over the persistence exporter, serializer and
 * importer — what the app's composition root wires on the device.
 */
export class SqliteBackupStore implements BackupStore {
    private readonly serializer = new BackupSerializer()

    constructor(
        private readonly db: NodeSqliteDatabase,
        private readonly clock: Clock
    ) {}

    async exportText(): Promise<string> {
        return this.serializer.serialize(
            await new BackupExporter(this.db, this.clock).export()
        )
    }

    async restoreText(
        text: string
    ): Promise<Result<BackupRestoreSummary, DomainError>> {
        const restored = await new BackupImporter(this.db).importText(text)
        return restored.ok
            ? Result.ok(restored.value)
            : Result.err(restored.error)
    }
}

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
