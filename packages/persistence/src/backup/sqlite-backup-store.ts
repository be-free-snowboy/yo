import type { BackupRestoreSummary, BackupStore } from '@yo/application'
import { Result, type Clock, type DomainError } from '@yo/domain'
import type { SqlDatabase } from '../sql/sql-database'
import { BackupExporter } from './backup-exporter'
import { BackupImporter } from './backup-importer'
import { BackupSerializer } from './backup-serializer'

/**
 * The application's `BackupStore` port over the exporter, serializer and importer — what
 * the app's composition root wires on the device (expo-sqlite) and the integration
 * suite wires over `node:sqlite`. Secrets never enter the document (invariant 1).
 */
export class SqliteBackupStore implements BackupStore {
    private readonly serializer = new BackupSerializer()

    constructor(
        private readonly db: SqlDatabase,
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
