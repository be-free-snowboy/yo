import { Result, type Clock } from '@yo/domain'
import type {
    BackupFileRef,
    BackupFiles,
    BackupRestoreSummary,
    BackupStore,
} from '../ports/backup'
import type { Repositories } from '../ports/repositories'
import { ApplicationError } from '../shared/errors'
import { SettingKeys } from '../shared/setting-keys'
import type { Outcome, UseCase } from '../shared/use-case'
import type { ActionPlanReminders } from '../action-plans/action-plans'

export interface ExportResult {
    readonly file: BackupFileRef
    readonly exportedAt: number
    readonly shared: boolean
}

/**
 * "백업 내보내기" (local-first, invariant 5): everything the user owns as one JSON file —
 * never the API keys (invariant 1) — written to app storage and, by default, handed to
 * the share sheet so it lands in Files or a cloud drive.
 */
export class ExportBackup implements UseCase<
    { readonly share?: boolean },
    ExportResult
> {
    constructor(
        private readonly deps: {
            readonly store: BackupStore
            readonly files: BackupFiles
            readonly repos: Pick<Repositories, 'settings'>
            readonly clock: Clock
        }
    ) {}

    async execute(
        input: { readonly share?: boolean } = {}
    ): Outcome<ExportResult> {
        const { store, files, repos, clock } = this.deps
        const text = await store.exportText()
        const now = clock.now()
        const file = await files.write(
            `yo-backup-${clock.today().toString()}.json`,
            text
        )
        const share = input.share ?? true
        if (share) await files.share(file)
        await repos.settings.set(SettingKeys.lastBackupAt, String(now))
        return Result.ok({ file, exportedAt: now, shared: share })
    }
}

/**
 * "가져오기" on a new phone or after reinstalling: the user picks a file; it is
 * validated and migrated before anything is replaced, in one transaction (a bad file
 * changes nothing). Reminders are re-planned from the restored action plans. API keys
 * are not in backups: AI must be connected again.
 */
export class ImportBackup implements UseCase<void, BackupRestoreSummary> {
    constructor(
        private readonly deps: {
            readonly store: BackupStore
            readonly files: BackupFiles
            readonly reminders: ActionPlanReminders
        }
    ) {}

    async execute(): Outcome<BackupRestoreSummary> {
        const text = await this.deps.files.pick()
        if (text === undefined)
            return Result.err(
                new ApplicationError(
                    'backup.cancelled',
                    'No backup file was chosen'
                )
            )
        const restored = await this.deps.store.restoreText(text)
        if (!restored.ok) return restored
        await this.deps.reminders.reschedule()
        return restored
    }
}
