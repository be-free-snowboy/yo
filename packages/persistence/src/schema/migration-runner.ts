import { InvariantViolation, Result } from '@yo/domain'
import { SchemaTooNewError } from '../errors'
import type { SqlDatabase } from '../sql/sql-database'
import { ConnectionPragmas } from './connection-pragmas'
import type { Migration } from './migration'

export interface MigrationReport {
    /** Version found before migrating. */
    readonly from: number
    /** Version after migrating. */
    readonly to: number
    /** Versions applied by this run, in order (empty when already current). */
    readonly applied: readonly number[]
}

/**
 * Brings a database up to the latest schema. Forward-only: versions are tracked in
 * `PRAGMA user_version`, each migration runs in its own transaction together with the
 * version bump (so a crash leaves the database at a consistent earlier version), and
 * foreign keys are re-checked before each commit. Re-running is a no-op. A database
 * written by a newer build is refused rather than touched.
 */
export class MigrationRunner {
    private readonly migrations: readonly Migration[]

    constructor(
        migrations: readonly Migration[],
        private readonly pragmas: ConnectionPragmas = new ConnectionPragmas()
    ) {
        migrations.forEach((m, index) => {
            if (m.version !== index + 1)
                throw new InvariantViolation(
                    `Migrations must be numbered 1..n without gaps; position ${index + 1} has version ${m.version}`
                )
        })
        this.migrations = Object.freeze([...migrations])
    }

    get latestVersion(): number {
        return this.migrations.length
    }

    async currentVersion(db: SqlDatabase): Promise<number> {
        const row = await db.get<{ user_version: number }>(
            'PRAGMA user_version'
        )
        return row?.user_version ?? 0
    }

    async migrate(
        db: SqlDatabase
    ): Promise<Result<MigrationReport, SchemaTooNewError>> {
        await this.pragmas.apply(db)
        const from = await this.currentVersion(db)
        if (from > this.latestVersion)
            return Result.err(new SchemaTooNewError(from, this.latestVersion))
        const applied: number[] = []
        for (const migration of this.migrations.slice(from)) {
            const ran = await db.transaction(async (tx) => {
                const version = await this.currentVersion(tx)
                if (version >= migration.version) return false
                await migration.up(tx)
                await this.assertForeignKeys(tx, migration)
                await tx.exec(`PRAGMA user_version = ${migration.version}`)
                return true
            })
            if (ran) applied.push(migration.version)
        }
        return Result.ok({ from, to: this.latestVersion, applied })
    }

    private async assertForeignKeys(tx: SqlDatabase, migration: Migration) {
        const violations = await tx.all('PRAGMA foreign_key_check')
        if (violations.length > 0)
            throw new InvariantViolation(
                `Migration ${migration.version} (${migration.description}) leaves ${violations.length} foreign key violation(s)`
            )
    }
}
