import { DomainError } from '@yo/domain'

/**
 * A stored row could not be turned back into a valid domain object. Raised (thrown)
 * by repositories, because the repository ports return plain values: the data on disk
 * is not what the code expects, which callers cannot handle locally. `table` and
 * `rowId` say exactly where to look; `cause` carries the underlying validation error.
 */
export class PersistenceCorruptionError extends DomainError {
    constructor(
        readonly table: string,
        readonly rowId: string,
        reason: string,
        override readonly cause?: unknown
    ) {
        super(
            'persistence.corrupt',
            `Corrupt row in ${table} (${rowId}): ${reason}`,
            {
                table,
                rowId,
                reason,
                ...(cause instanceof DomainError
                    ? { causeCode: cause.code }
                    : {}),
            }
        )
    }
}

/**
 * A write would break a storage-level rule that the domain cannot see on its own
 * (an immutable goal version saved twice with different values, a second active
 * plan for the same week, …). Thrown by repositories.
 */
export class PersistenceConflictError extends DomainError {}

/** The database was written by a newer Yo than this build knows; refusing to touch it. */
export class SchemaTooNewError extends DomainError {
    constructor(
        readonly found: number,
        readonly supported: number
    ) {
        super(
            'persistence.schema_too_new',
            `Database schema version ${found} is newer than the supported version ${supported}`,
            { found, supported }
        )
    }
}

/** One problem found in a backup document, addressed by a JSON path. */
export interface BackupIssue {
    readonly path: string
    readonly code: string
    readonly message: string
}

/**
 * Base for every expected backup failure. `issues` lists every problem found, so a
 * user (or support) can see all of them at once instead of fixing one per attempt.
 */
export class BackupError extends DomainError {
    constructor(
        code: string,
        message: string,
        readonly issues: readonly BackupIssue[] = []
    ) {
        super(code, message, { issues })
    }
}

/** Not a Yo backup at all (not JSON, wrong `format`, no version). */
export class BackupFormatError extends BackupError {}

/** A backup from a newer Yo, or a version no migration chain reaches. */
export class BackupVersionError extends BackupError {}

/** A well-formed backup whose records fail validation. Nothing was written. */
export class BackupValidationError extends BackupError {}
