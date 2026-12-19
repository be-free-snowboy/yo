import { describe, expect, it } from 'vitest'
import { Result, DomainError } from '@yo/domain'
import { ACTION_PLAN_ID_PREFIX } from '../action-plans/action-plans'
import { SettingKeys } from '../shared/setting-keys'
import { MemoryBackupStore, createTestApplication } from '../testing'
import { onboard } from './fixtures'

describe('backup (백업 내보내기 / 가져오기)', () => {
    it('exports a dated file, shares it and remembers when', async () => {
        const t = createTestApplication()
        const r = (await t.app.exportBackup.execute()).unwrap()
        expect(r.file.fileName).toBe('yo-backup-2026-12-18.json')
        expect(r.shared).toBe(true)
        expect(t.backupFiles.shared).toEqual([r.file])
        expect(t.backupFiles.written.get(r.file.fileName)).toContain(
            'yo-backup'
        )
        expect(await t.repos.settings.get(SettingKeys.lastBackupAt)).toBe(
            String(t.clock.now())
        )
        const quiet = (
            await t.app.exportBackup.execute({ share: false })
        ).unwrap()
        expect(quiet.shared).toBe(false)
        expect(t.backupFiles.shared).toHaveLength(1)
    })

    it('imports the picked file and re-plans reminders', async () => {
        const t = createTestApplication()
        await onboard(t)
        await t.app.createActionPlan.execute({
            weekday: 'sat',
            time: '10:00',
            place: '',
        })
        t.notifications.pending.clear()
        t.backupFiles.nextPick = '{"format":"yo-backup","version":2}'
        const r = (await t.app.importBackup.execute()).unwrap()
        expect(r.fromVersion).toBe(2)
        expect(t.notifications.withPrefix(ACTION_PLAN_ID_PREFIX)).toHaveLength(
            2
        )
    })

    it('a cancelled pick or an invalid file changes nothing', async () => {
        const failing = new MemoryBackupStore(
            '{}',
            Result.err(new DomainError('backup.format', 'not a backup'))
        )
        const t = createTestApplication({ backupStore: failing })
        const cancelled = await t.app.importBackup.execute()
        expect(!cancelled.ok && cancelled.error.code).toBe('backup.cancelled')
        t.backupFiles.nextPick = 'garbage'
        const invalid = await t.app.importBackup.execute()
        expect(!invalid.ok && invalid.error.code).toBe('backup.format')
        expect(failing.restored).toBeUndefined()
        expect(t.notifications.cancelled).toEqual([])
    })
})
