import type { DomainError, Result } from '@yo/domain'

/** What a restore wrote (mirrors the persistence importer's summary). */
export interface BackupRestoreSummary {
    /** Version of the file before migration. */
    readonly fromVersion: number
    readonly exportedAt: number
    readonly counts: Readonly<Record<string, number>>
    readonly skippedSecretSettings: number
}

/**
 * The database side of a backup, implemented over the persistence exporter, serializer
 * and importer (`BackupExporter` → `BackupSerializer.serialize`; `BackupImporter.importText`).
 * Secrets are never part of the document (invariant 1).
 */
export interface BackupStore {
    /** Serialized backup document of everything the user owns, from one snapshot. */
    exportText(): Promise<string>
    /** Validates, migrates and replaces all data in one transaction, or changes nothing. */
    restoreText(
        text: string
    ): Promise<Result<BackupRestoreSummary, DomainError>>
}

/** A backup file written to the app's storage. */
export interface BackupFileRef {
    readonly uri: string
    readonly fileName: string
}

/** The file side: app storage, the share sheet and the document picker. */
export interface BackupFiles {
    write(fileName: string, text: string): Promise<BackupFileRef>
    /** Opens the share sheet (Files, iCloud Drive, Google Drive …). */
    share(file: BackupFileRef): Promise<void>
    /** Lets the user pick a backup file; `undefined` when cancelled. */
    pick(): Promise<string | undefined>
}
