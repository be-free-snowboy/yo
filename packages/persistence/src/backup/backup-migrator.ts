import { InvariantViolation, Result } from '@yo/domain'
import { BackupVersionError, type BackupError } from '../errors'
import {
    CURRENT_BACKUP_VERSION,
    type VersionedDocument,
} from './backup-document'

/**
 * Upgrades a backup document from `from` to `from + 1` (Strategy). Migrations are
 * pure JSON transformations: they never consult the database or the clock, so the
 * same old file always upgrades to the same new document.
 */
export interface BackupMigration {
    readonly from: number
    migrate(document: VersionedDocument): Result<VersionedDocument, BackupError>
}

/**
 * Applies a chain of `BackupMigration`s until the document reaches the current
 * version. Refuses documents from the future and gaps in the chain.
 */
export class BackupMigrator {
    private readonly byFrom: ReadonlyMap<number, BackupMigration>

    constructor(
        migrations: readonly BackupMigration[] = [],
        readonly currentVersion: number = CURRENT_BACKUP_VERSION
    ) {
        const byFrom = new Map<number, BackupMigration>()
        for (const migration of migrations) {
            if (migration.from >= currentVersion || byFrom.has(migration.from))
                throw new InvariantViolation(
                    `Invalid backup migration from version ${migration.from}`
                )
            byFrom.set(migration.from, migration)
        }
        this.byFrom = byFrom
    }

    migrate(
        document: VersionedDocument
    ): Result<VersionedDocument, BackupError> {
        if (document.version > this.currentVersion) {
            return Result.err(
                new BackupVersionError(
                    'backup.too_new',
                    `This backup was made by a newer Yo (version ${document.version}); update the app to restore it`
                )
            )
        }
        let current = document
        while (current.version < this.currentVersion) {
            const step = this.byFrom.get(current.version)
            if (!step) {
                return Result.err(
                    new BackupVersionError(
                        'backup.unsupported_version',
                        `Backups of version ${current.version} cannot be restored by this build`
                    )
                )
            }
            const next = step.migrate(current)
            if (!next.ok) return next
            if (next.value.version !== current.version + 1)
                throw new InvariantViolation(
                    `Backup migration from ${current.version} produced version ${next.value.version}`
                )
            current = next.value
        }
        return Result.ok(current)
    }
}
