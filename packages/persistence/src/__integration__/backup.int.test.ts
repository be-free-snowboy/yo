import { readFileSync } from 'node:fs'
import { InvariantViolation, Result } from '@yo/domain'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
    BackupDecoder,
    BackupExporter,
    BackupImporter,
    BackupMigrator,
    BackupSerializer,
    type BackupContents,
    type BackupDocument,
    type BackupMigration,
    type VersionedDocument,
} from '../backup'
import {
    BackupFormatError,
    BackupValidationError,
    BackupVersionError,
    type BackupError,
} from '../errors'
import { NodeSqliteDatabase } from '../node'
import { createRepositories } from '../repositories'
import { fixedClock, freshDb, plain, planId } from '../__tests__/fixtures'
import { dumpTables, seedEverything } from './seed'

const serializer = new BackupSerializer()
const clock = fixedClock()

let source: NodeSqliteDatabase
let target: NodeSqliteDatabase
beforeEach(async () => {
    source = await freshDb()
    target = await freshDb()
})
afterEach(async () => {
    await source.close()
    await target.close()
})

function sortRows(dump: Record<string, unknown[]>) {
    return Object.fromEntries(
        Object.entries(dump).map(([table, rows]) => [
            table,
            rows
                .map((row) =>
                    JSON.stringify(row, (_k, v: unknown) =>
                        v instanceof Uint8Array ? [...v] : v
                    )
                )
                .toSorted(),
        ])
    )
}

const SECRET_KEYS = ['secret.openai', 'ai.apiKey', 'OPENROUTER_TOKEN']

async function exportText(db: NodeSqliteDatabase) {
    return serializer.serialize(await new BackupExporter(db, clock).export())
}

function errorOf<T>(result: Result<T, BackupError>): BackupError {
    expect(result.ok).toBe(false)
    return result.match({
        ok: () => {
            throw new Error('expected an error')
        },
        err: (e) => e,
    })
}

describe('backup round trip', () => {
    it('export → import into a fresh database reproduces every row exactly', async () => {
        await seedEverything(source)
        const text = await exportText(source)

        const summary = (
            await new BackupImporter(target).importText(text)
        ).unwrap()
        expect(summary).toEqual({
            fromVersion: 1,
            exportedAt: clock.now(),
            counts: {
                profile: 1,
                exercises: 3,
                motionTemplates: 2,
                setPieces: 5,
                weekPlans: 3,
                sessions: 2,
                setLogs: 3,
                actionPlans: 2,
                settings: 2,
            },
            skippedSecretSettings: 0,
        })

        const original = await dumpTables(source)
        original.settings = original.settings!.filter(
            (row) => !SECRET_KEYS.includes((row as { key: string }).key)
        )
        expect(sortRows(await dumpTables(target))).toEqual(sortRows(original))
        // …and the restored database exports the same document.
        expect(await exportText(target)).toBe(text)
    })

    it('restores the same domain objects, frames bit-exact', async () => {
        await seedEverything(source)
        await new BackupImporter(target).importText(await exportText(source))
        const a = createRepositories(source)
        const b = createRepositories(target)
        expect(plain(await b.templates.all())).toEqual(
            plain(await a.templates.all())
        )
        expect(plain(await b.sessions.all())).toEqual(
            plain(await a.sessions.all())
        )
        expect(plain(await b.setPieces.all())).toEqual(
            plain(await a.setPieces.all())
        )
        expect((await b.exercises.list()).map((e) => e.id)).toEqual([
            'ex.step-up',
            'ex.plank',
        ])
    })

    it('replaces all existing data', async () => {
        await seedEverything(target)
        const empty = await exportText(source)
        const summary = (
            await new BackupImporter(target).importText(empty)
        ).unwrap()
        expect(summary.counts.exercises).toBe(0)
        for (const rows of Object.values(await dumpTables(target)))
            expect(rows).toEqual([])
    })

    it('never exports credential-like settings (invariant 1)', async () => {
        await seedEverything(source)
        const text = await exportText(source)
        expect(text).not.toContain('sk-live')
        for (const key of SECRET_KEYS) expect(text).not.toContain(key)
        const document = JSON.parse(text) as BackupDocument
        expect(document.data.settings.map((s) => s.key)).toEqual([
            'ai.provider',
            'policy.overrides',
        ])
    })

    it('drops credential-like settings found in a backup file', async () => {
        const document = JSON.parse(await exportText(source)) as BackupDocument
        document.data.settings.push(
            { key: 'secret.x', value: 'sk' },
            { key: 'theme', value: 'dark' }
        )
        const summary = (
            await new BackupImporter(target).import(document)
        ).unwrap()
        expect(summary.skippedSecretSettings).toBe(1)
        expect(await createRepositories(target).settings.entries()).toEqual([
            { key: 'theme', value: 'dark' },
        ])
    })

    it('imports the committed v1 golden file (format freeze)', async () => {
        const text = readFileSync(
            new URL('./fixtures/backup-v1.json', import.meta.url),
            'utf8'
        )
        const summary = (
            await new BackupImporter(target).importText(text)
        ).unwrap()
        expect(summary.counts).toMatchObject({ sessions: 2, setLogs: 3 })
        const reexported = JSON.parse(
            await exportText(target)
        ) as BackupDocument
        const golden = JSON.parse(text) as BackupDocument
        expect(reexported.data).toEqual(golden.data)
    })
})

describe('backup validation', () => {
    async function snapshotTarget() {
        await seedEverything(target)
        return sortRows(await dumpTables(target))
    }

    it('rejects a backup with invalid records, lists every issue, and writes nothing', async () => {
        const before = await snapshotTarget()
        await seedEverything(source)
        const document = JSON.parse(await exportText(source)) as {
            data: Record<string, Record<string, unknown>[]>
        }
        const data = document.data
        data.sessions![0]!.rpe = 11
        data.exercises![0]!.muscles = 'quads'
        data.motionTemplates![0]!.frames = 'not base64!'
        data.setPieces![1]!.exerciseId = 'ex.unknown'
        data.weekPlans![0]!.weekStart = '2026-02-30'
        data.actionPlans!.push({ ...data.actionPlans![0]! })
        data.settings!.push({ key: 'ai.provider', value: 'dup' })

        const error = errorOf(await new BackupImporter(target).import(document))
        expect(error).toBeInstanceOf(BackupValidationError)
        expect(error.code).toBe('backup.invalid')
        expect(error.issues.map((i) => [i.path, i.code])).toEqual([
            ['$.data.exercises[0].muscles', 'backup.shape'],
            ['$.data.motionTemplates[0].frames', 'backup.frames'],
            [
                '$.data.exercises[id=ex.step-up].motionTemplateId',
                'backup.missing_reference',
            ],
            // [0] and [2] belong to the invalid exercise, [1] to an unknown one.
            ['$.data.setPieces[0].exerciseId', 'backup.missing_reference'],
            ['$.data.setPieces[1].exerciseId', 'backup.missing_reference'],
            ['$.data.setPieces[2].exerciseId', 'backup.missing_reference'],
            ['$.data.weekPlans[0]', 'date.invalid'],
            ['$.data.sessions[0]', 'rpe.out_of_range'],
            ['$.data.actionPlans[2]', 'backup.duplicate'],
            ['$.data.settings[2]', 'backup.duplicate'],
        ])
        expect(sortRows(await dumpTables(target))).toEqual(before)
    })

    it('checks cross-record rules the database enforces', async () => {
        await seedEverything(source)
        const document = JSON.parse(await exportText(source)) as BackupDocument
        const data = document.data as unknown as Record<
            string,
            Record<string, unknown>[]
        >
        data.exercises!.push({ ...data.exercises![0]! })
        data.motionTemplates!.push({
            ...data.motionTemplates![0]!,
            id: 'tpl.copy',
        })
        data.motionTemplates![1]!.exerciseId = 'ex.nowhere'
        data.setPieces!.push({ ...data.setPieces![0]! })
        data.weekPlans!.push({
            ...data.weekPlans![2]!,
            id: 'plan.dup',
        })
        data.weekPlans!.push({ ...data.weekPlans![0]! })
        const session = data.sessions![0]! as {
            planId?: string
            setLogs: Record<string, unknown>[]
        }
        session.planId = 'plan.missing'
        session.setLogs.push({ ...session.setLogs[0]! })
        session.setLogs[2]!.exerciseId = 'ex.nowhere'
        data.sessions!.push({ ...data.sessions![1]! })
        const error = errorOf(await new BackupImporter(target).import(document))
        expect(error.issues.map((i) => [i.path, i.code])).toEqual([
            ['$.data.exercises[3]', 'backup.duplicate'],
            [
                '$.data.motionTemplates[1].exerciseId',
                'backup.missing_reference',
            ],
            ['$.data.motionTemplates[2].version', 'backup.duplicate'],
            ['$.data.setPieces[5]', 'backup.duplicate'],
            ['$.data.weekPlans[3].status', 'backup.duplicate'],
            ['$.data.weekPlans[4]', 'backup.duplicate'],
            ['$.data.sessions[0].planId', 'backup.missing_reference'],
            [
                '$.data.sessions[0].setLogs[2].exerciseId',
                'backup.missing_reference',
            ],
            ['$.data.sessions[0].setLogs[3]', 'backup.duplicate'],
            ['$.data.sessions[2]', 'backup.duplicate'],
        ])
    })

    it('rejects files that are not Yo backups', async () => {
        const importer = new BackupImporter(target)
        const cases: [unknown, string][] = [
            [null, 'backup.format'],
            [[], 'backup.format'],
            [{ format: 'other', version: 1 }, 'backup.format'],
            [{ format: 'yo-backup' }, 'backup.version'],
            [{ format: 'yo-backup', version: 1.5 }, 'backup.version'],
            [{ format: 'yo-backup', version: -1 }, 'backup.version'],
        ]
        for (const [value, code] of cases) {
            const error = errorOf(await importer.import(value))
            expect(error).toBeInstanceOf(BackupFormatError)
            expect(error.code).toBe(code)
        }
        const notJson = errorOf(await importer.importText('{"format": "yo'))
        expect(notJson.code).toBe('backup.not_json')
    })

    it('rejects a v1 document with a broken envelope', async () => {
        const error = errorOf(
            await new BackupImporter(target).import({
                format: 'yo-backup',
                version: 1,
                exportedAt: 'yesterday',
            })
        )
        expect(error.issues).toEqual([
            {
                path: '$.exportedAt',
                code: 'backup.shape',
                message: 'expected integer, got yesterday',
            },
        ])
        const missing = errorOf(
            await new BackupImporter(target).import({
                format: 'yo-backup',
                version: 1,
                exportedAt: 1,
                schemaVersion: 1,
                data: { profile: null },
            })
        )
        expect(missing.issues[0]!.path).toBe('$.data.exercises')
    })

    it('refuses backups from a newer Yo and versions without a migration', async () => {
        const importer = new BackupImporter(target)
        const tooNew = errorOf(
            await importer.import({ format: 'yo-backup', version: 2 })
        )
        expect(tooNew).toBeInstanceOf(BackupVersionError)
        expect(tooNew.code).toBe('backup.too_new')
        const old = errorOf(
            await importer.import({ format: 'yo-backup', version: 0 })
        )
        expect(old.code).toBe('backup.unsupported_version')
    })

    it('requires a migrated database', async () => {
        const raw = NodeSqliteDatabase.open()
        const text = await exportText(source)
        await expect(new BackupImporter(raw).importText(text)).rejects.toThrow(
            InvariantViolation
        )
        await raw.close()
    })

    it('rolls back completely if the write itself fails', async () => {
        const before = await snapshotTarget()
        await seedEverything(source)
        /** A decoder that lets through what the database will refuse. */
        class LaxDecoder extends BackupDecoder {
            override decode(document: VersionedDocument) {
                return super
                    .decode(document)
                    .map((contents): BackupContents => ({
                        ...contents,
                        sessions: contents.sessions.map((s) =>
                            Object.assign(
                                Object.create(Object.getPrototypeOf(s)),
                                {
                                    ...s,
                                    planId: planId('plan.missing'),
                                }
                            )
                        ),
                    }))
            }
        }
        const importer = new BackupImporter(target, {
            decoder: new LaxDecoder(),
        })
        await expect(
            importer.importText(await exportText(source))
        ).rejects.toThrow(/FOREIGN KEY/)
        expect(sortRows(await dumpTables(target))).toEqual(before)
    })
})

describe('backup migration through the importer', () => {
    /** Test-only: an imagined v0 format that named templates `templates`. */
    const v0ToV1: BackupMigration = {
        from: 0,
        migrate(document: VersionedDocument) {
            const { templates, ...rest } = document.data as Record<
                string,
                unknown
            >
            return Result.ok({
                ...document,
                version: 1,
                schemaVersion: 1,
                data: { ...rest, motionTemplates: templates },
            })
        },
    }

    it('upgrades a v0 document and restores it', async () => {
        await seedEverything(source)
        const current = JSON.parse(await exportText(source)) as BackupDocument
        const { motionTemplates, ...rest } = current.data
        const v0 = {
            format: 'yo-backup',
            version: 0,
            exportedAt: current.exportedAt,
            data: { ...rest, templates: motionTemplates },
        }
        const importer = new BackupImporter(target, {
            migrator: new BackupMigrator([v0ToV1]),
        })
        const summary = (await importer.import(v0)).unwrap()
        expect(summary.fromVersion).toBe(0)
        expect(summary.counts.motionTemplates).toBe(2)
        expect(await exportText(target)).toBe(serializer.serialize(current))
    })
})
