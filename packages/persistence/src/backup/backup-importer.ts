import { InvariantViolation, Result } from '@yo/domain'
import type { BackupError } from '../errors'
import { SqliteRepositories } from '../repositories/sqlite-repositories'
import { MigrationRunner } from '../schema/migration-runner'
import { YO_MIGRATIONS } from '../schema/migrations'
import type { SqlDatabase } from '../sql/sql-database'
import type { VersionedDocument } from './backup-document'
import { BackupDecoder, type BackupContents } from './backup-decoder'
import { BackupMigrator } from './backup-migrator'
import { BackupSerializer } from './backup-serializer'

export interface ImportSummary {
    /** Version of the file before migration. */
    readonly fromVersion: number
    readonly exportedAt: number
    readonly counts: {
        readonly profile: number
        readonly exercises: number
        readonly motionTemplates: number
        readonly setPieces: number
        readonly weekPlans: number
        readonly sessions: number
        readonly setLogs: number
        readonly actionPlans: number
        readonly settings: number
    }
    readonly skippedSecretSettings: number
}

/** Child tables first, so deletes never trip a foreign key. */
const TABLES_TO_CLEAR = [
    'set_logs',
    'sessions',
    'week_plan_items',
    'week_plans',
    'set_pieces',
    'motion_templates',
    'exercises',
    'action_plans',
    'settings',
    'profile',
] as const

export interface BackupImporterOptions {
    readonly serializer?: BackupSerializer
    readonly migrator?: BackupMigrator
    readonly decoder?: BackupDecoder
    readonly runner?: MigrationRunner
}

/**
 * Restores a backup: parse → upgrade (`BackupMigrator`) → validate every record
 * (`BackupDecoder`) → replace **all** data in one transaction. If anything is invalid
 * nothing is written; if the write itself fails it is rolled back, so the previous
 * data survives intact.
 */
export class BackupImporter {
    private readonly serializer: BackupSerializer
    private readonly migrator: BackupMigrator
    private readonly decoder: BackupDecoder
    private readonly runner: MigrationRunner

    constructor(
        private readonly db: SqlDatabase,
        options: BackupImporterOptions = {}
    ) {
        this.serializer = options.serializer ?? new BackupSerializer()
        this.migrator = options.migrator ?? new BackupMigrator()
        this.decoder = options.decoder ?? new BackupDecoder()
        this.runner = options.runner ?? new MigrationRunner(YO_MIGRATIONS)
    }

    /** Restores from file text. */
    async importText(
        text: string
    ): Promise<Result<ImportSummary, BackupError>> {
        const parsed = this.serializer.parse(text)
        return parsed.ok
            ? this.importDocument(parsed.value)
            : Result.err(parsed.error)
    }

    /** Restores from an already-parsed JSON value. */
    async import(value: unknown): Promise<Result<ImportSummary, BackupError>> {
        const recognised = this.serializer.recognise(value)
        return recognised.ok
            ? this.importDocument(recognised.value)
            : Result.err(recognised.error)
    }

    private async importDocument(
        document: VersionedDocument
    ): Promise<Result<ImportSummary, BackupError>> {
        const migrated = this.migrator.migrate(document)
        if (!migrated.ok) return Result.err(migrated.error)
        const contents = this.decoder.decode(migrated.value)
        if (!contents.ok) return Result.err(contents.error)
        await this.assertSchemaCurrent()
        await this.db.transaction(async (tx) => {
            for (const table of TABLES_TO_CLEAR)
                await tx.exec(`DELETE FROM ${table}`)
            await this.write(new SqliteRepositories(tx), contents.value)
        })
        return Result.ok(this.summarize(document.version, contents.value))
    }

    private async write(repos: SqliteRepositories, c: BackupContents) {
        for (const { exercise } of c.exercises)
            await repos.exercises.save(exercise)
        for (const template of c.templates) await repos.templates.save(template)
        for (const { exercise, archived } of c.exercises)
            if (archived) await repos.exercises.archive(exercise.id)
        for (const piece of c.setPieces) await repos.setPieces.save(piece)
        for (const plan of c.plans) await repos.plans.save(plan)
        for (const session of c.sessions) await repos.sessions.save(session)
        for (const plan of c.actionPlans) await repos.actionPlans.save(plan)
        for (const { key, value } of c.settings)
            await repos.settings.set(key, value)
        if (c.profile) await repos.profile.save(c.profile)
    }

    private async assertSchemaCurrent() {
        const version = await this.runner.currentVersion(this.db)
        if (version !== this.runner.latestVersion)
            throw new InvariantViolation(
                `Run migrations before importing (schema ${version}, expected ${this.runner.latestVersion})`
            )
    }

    private summarize(fromVersion: number, c: BackupContents): ImportSummary {
        return {
            fromVersion,
            exportedAt: c.exportedAt,
            counts: {
                profile: c.profile ? 1 : 0,
                exercises: c.exercises.length,
                motionTemplates: c.templates.length,
                setPieces: c.setPieces.length,
                weekPlans: c.plans.length,
                sessions: c.sessions.length,
                setLogs: c.sessions.reduce((n, s) => n + s.setLogs.length, 0),
                actionPlans: c.actionPlans.length,
                settings: c.settings.length,
            },
            skippedSecretSettings: c.skippedSecretSettings,
        }
    }
}
