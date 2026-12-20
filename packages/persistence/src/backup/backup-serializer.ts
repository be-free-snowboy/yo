import { Result } from '@yo/domain'
import { BackupFormatError } from '../errors'
import {
    BACKUP_FORMAT,
    type BackupDocument,
    type VersionedDocument,
} from './backup-document'

/** Backup document ⇄ file text. Parsing only recognises the envelope. */
export class BackupSerializer {
    serialize(document: BackupDocument): string {
        return JSON.stringify(document)
    }

    parse(input: string): Result<VersionedDocument, BackupFormatError> {
        let value: unknown
        try {
            value = JSON.parse(input)
        } catch {
            return Result.err(
                new BackupFormatError(
                    'backup.not_json',
                    'The file is not a Yo backup (not JSON)'
                )
            )
        }
        return this.recognise(value)
    }

    /** Checks that an already-parsed value is a Yo backup of some version. */
    recognise(value: unknown): Result<VersionedDocument, BackupFormatError> {
        if (
            typeof value !== 'object' ||
            value === null ||
            Array.isArray(value) ||
            (value as { format?: unknown }).format !== BACKUP_FORMAT
        ) {
            return Result.err(
                new BackupFormatError(
                    'backup.format',
                    `The file is not a Yo backup (format must be "${BACKUP_FORMAT}")`
                )
            )
        }
        const version = (value as { version?: unknown }).version
        if (
            typeof version !== 'number' ||
            !Number.isInteger(version) ||
            version < 0
        ) {
            return Result.err(
                new BackupFormatError(
                    'backup.version',
                    'The backup has no valid version'
                )
            )
        }
        return Result.ok(value as VersionedDocument)
    }
}
