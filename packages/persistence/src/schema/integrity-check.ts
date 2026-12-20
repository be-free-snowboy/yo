import { DomainError, Result } from '@yo/domain'
import type { SqlDatabase } from '../sql/sql-database'

/** The database file failed SQLite's own consistency checks. */
export class IntegrityError extends DomainError {
    constructor(readonly problems: readonly string[]) {
        super(
            'persistence.integrity',
            `Database integrity check failed: ${problems.slice(0, 5).join('; ')}`,
            { problems }
        )
    }
}

/**
 * Runs SQLite's structural check (`quick_check`) and the foreign key check. Cheap
 * enough to run before a backup or after a crash, so damage is noticed while an older
 * backup can still repair it.
 */
export class IntegrityCheck {
    async run(db: SqlDatabase): Promise<Result<true, IntegrityError>> {
        const problems: string[] = []
        const rows = await db.all<{ quick_check: string }>('PRAGMA quick_check')
        for (const row of rows)
            if (row.quick_check !== 'ok') problems.push(row.quick_check)
        const fks = await db.all<{ table: string; parent: string }>(
            'PRAGMA foreign_key_check'
        )
        for (const fk of fks)
            problems.push(`${fk.table} row references missing ${fk.parent}`)
        return problems.length === 0
            ? Result.ok(true)
            : Result.err(new IntegrityError(problems))
    }
}
