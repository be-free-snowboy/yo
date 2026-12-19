import { InvariantViolation, Result } from '@yo/domain'
import { describe, expect, it } from 'vitest'
import {
    BackupMigrator,
    BackupSerializer,
    CURRENT_BACKUP_VERSION,
    type BackupMigration,
    type VersionedDocument,
} from '../backup'
import { BackupError, BackupVersionError } from '../errors'

const step = (
    from: number,
    transform: (doc: VersionedDocument) => Record<string, unknown> = (d) => d
): BackupMigration => ({
    from,
    migrate: (doc) =>
        Result.ok({
            ...transform(doc),
            format: 'yo-backup',
            version: from + 1,
        }),
})

const doc = (version: number, extra: Record<string, unknown> = {}) =>
    ({ format: 'yo-backup', version, ...extra }) as VersionedDocument

describe('BackupMigrator', () => {
    it('ships with v1 as the current version and no migrations', () => {
        const migrator = new BackupMigrator()
        expect(migrator.currentVersion).toBe(CURRENT_BACKUP_VERSION)
        expect(CURRENT_BACKUP_VERSION).toBe(1)
        expect(migrator.migrate(doc(1)).unwrap()).toEqual(doc(1))
    })

    it('chains migrations step by step to the current version', () => {
        const trail: number[] = []
        const migrator = new BackupMigrator(
            [
                step(2, (d) => {
                    trail.push(2)
                    return { ...d, c: true }
                }),
                step(0, (d) => {
                    trail.push(0)
                    return { ...d, a: true }
                }),
                step(1, (d) => {
                    trail.push(1)
                    return { ...d, b: true }
                }),
            ],
            3
        )
        expect(migrator.migrate(doc(0)).unwrap()).toEqual(
            doc(3, { a: true, b: true, c: true })
        )
        expect(trail).toEqual([0, 1, 2])
        expect(migrator.migrate(doc(2)).unwrap()).toEqual(doc(3, { c: true }))
    })

    it('refuses documents from the future and gaps in the chain', () => {
        const migrator = new BackupMigrator([step(1)], 2)
        const tooNew = migrator.migrate(doc(3))
        expect(tooNew.match({ ok: () => null, err: (e) => e })).toBeInstanceOf(
            BackupVersionError
        )
        const gap = migrator.migrate(doc(0))
        expect(gap.match({ ok: () => '', err: (e) => e.code })).toBe(
            'backup.unsupported_version'
        )
    })

    it('propagates a migration failure', () => {
        const failing: BackupMigration = {
            from: 0,
            migrate: () =>
                Result.err(new BackupError('backup.legacy', 'cannot convert')),
        }
        const result = new BackupMigrator([failing]).migrate(doc(0))
        expect(result.match({ ok: () => '', err: (e) => e.code })).toBe(
            'backup.legacy'
        )
    })

    it('rejects malformed chains (programmer errors)', () => {
        expect(() => new BackupMigrator([step(1)], 1)).toThrow(
            InvariantViolation
        )
        expect(() => new BackupMigrator([step(0), step(0)], 2)).toThrow(
            InvariantViolation
        )
        const skipping: BackupMigration = {
            from: 0,
            migrate: (d) => Result.ok({ ...d, version: 2 }),
        }
        expect(() => new BackupMigrator([skipping], 2).migrate(doc(0))).toThrow(
            InvariantViolation
        )
    })
})

describe('BackupSerializer', () => {
    it('round-trips text and recognises the envelope', () => {
        const serializer = new BackupSerializer()
        const parsed = serializer.parse('{"format":"yo-backup","version":1}')
        expect(parsed.unwrap()).toEqual(doc(1))
        expect(serializer.parse('nope').ok).toBe(false)
    })
})
