import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { InvariantViolation } from '@yo/domain'
import { describe, expect, it } from 'vitest'
import { SchemaTooNewError } from '../errors'
import { NodeSqliteDatabase } from '../node'
import { IntegrityCheck } from '../schema/integrity-check'
import { SqlScriptMigration, type Migration } from '../schema/migration'
import { MigrationRunner } from '../schema/migration-runner'
import { CURRENT_SCHEMA_VERSION, YO_MIGRATIONS } from '../schema/migrations'

const TABLES = [
    'action_plans',
    'exercises',
    'motion_templates',
    'profile',
    'sessions',
    'set_logs',
    'set_pieces',
    'settings',
    'week_plan_items',
    'week_plans',
]

async function tables(db: NodeSqliteDatabase) {
    const rows = await db.all<{ name: string }>(
        "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name"
    )
    return rows.map((r) => r.name)
}

describe('MigrationRunner', () => {
    it('creates the current schema on a fresh database', async () => {
        const db = NodeSqliteDatabase.open()
        const runner = new MigrationRunner(YO_MIGRATIONS)
        expect(await runner.currentVersion(db)).toBe(0)
        const report = (await runner.migrate(db)).unwrap()
        expect(report).toEqual({ from: 0, to: 2, applied: [1, 2] })
        expect(CURRENT_SCHEMA_VERSION).toBe(2)
        expect(await runner.currentVersion(db)).toBe(2)
        expect(await tables(db)).toEqual(TABLES)
        expect(
            await db.get<{ foreign_keys: number }>('PRAGMA foreign_keys')
        ).toEqual({ foreign_keys: 1 })
        await db.close()
    })

    it('is idempotent', async () => {
        const db = NodeSqliteDatabase.open()
        const runner = new MigrationRunner(YO_MIGRATIONS)
        await runner.migrate(db)
        const again = (await runner.migrate(db)).unwrap()
        expect(again).toEqual({ from: 2, to: 2, applied: [] })
        await db.close()
    })

    it('refuses a database written by a newer build and leaves it untouched', async () => {
        const db = NodeSqliteDatabase.open()
        await db.exec('PRAGMA user_version = 7')
        const result = await new MigrationRunner(YO_MIGRATIONS).migrate(db)
        expect(result.ok).toBe(false)
        const error = result.match({ ok: () => null, err: (e) => e })
        expect(error).toBeInstanceOf(SchemaTooNewError)
        expect(error).toMatchObject({
            code: 'persistence.schema_too_new',
            found: 7,
            supported: 2,
        })
        expect(await tables(db)).toEqual([])
        await db.close()
    })

    it('applies only the missing steps, each atomically with its version bump', async () => {
        const db = NodeSqliteDatabase.open()
        const steps: Migration[] = [
            new SqlScriptMigration(1, 'a', ['CREATE TABLE a (x INTEGER)']),
            new SqlScriptMigration(2, 'b', ['CREATE TABLE b (x INTEGER)']),
            new SqlScriptMigration(3, 'broken', [
                'CREATE TABLE c (x INTEGER)',
                'INSERT INTO nowhere VALUES (1)',
            ]),
        ]
        await new MigrationRunner(steps.slice(0, 1)).migrate(db)
        await expect(new MigrationRunner(steps).migrate(db)).rejects.toThrow(
            /no such table/
        )
        // Step 2 committed; step 3 rolled back entirely, version included.
        expect(await new MigrationRunner(steps).currentVersion(db)).toBe(2)
        expect(await tables(db)).toEqual(['a', 'b'])
        await db.close()
    })

    it('fails a migration that leaves foreign keys dangling', async () => {
        const db = NodeSqliteDatabase.open()
        const steps = [
            new SqlScriptMigration(1, 'tables', [
                'CREATE TABLE p (id INTEGER PRIMARY KEY)',
                'CREATE TABLE c (pid INTEGER REFERENCES p (id) DEFERRABLE INITIALLY DEFERRED)',
            ]),
            new SqlScriptMigration(2, 'dangling', [
                'INSERT INTO c (pid) VALUES (5)',
            ]),
        ]
        await expect(new MigrationRunner(steps).migrate(db)).rejects.toThrow(
            /foreign key violation/
        )
        expect(await new MigrationRunner(steps).currentVersion(db)).toBe(1)
        await db.close()
    })

    it('rejects a migration list with gaps', () => {
        expect(
            () => new MigrationRunner([new SqlScriptMigration(2, 'x', [])])
        ).toThrow(InvariantViolation)
    })

    it('uses write-ahead logging on a file database', async () => {
        const dir = mkdtempSync(join(tmpdir(), 'yo-migrate-'))
        try {
            const db = NodeSqliteDatabase.open(join(dir, 'yo.db'))
            ;(await new MigrationRunner(YO_MIGRATIONS).migrate(db)).unwrap()
            expect(
                await db.get<{ journal_mode: string }>('PRAGMA journal_mode')
            ).toEqual({ journal_mode: 'wal' })
            await db.close()
        } finally {
            rmSync(dir, { recursive: true, force: true })
        }
    })
})

describe('IntegrityCheck', () => {
    it('passes on a healthy database', async () => {
        const db = NodeSqliteDatabase.open()
        await new MigrationRunner(YO_MIGRATIONS).migrate(db)
        expect((await new IntegrityCheck().run(db)).ok).toBe(true)
        await db.close()
    })

    it('reports dangling references', async () => {
        const db = NodeSqliteDatabase.open()
        await new MigrationRunner(YO_MIGRATIONS).migrate(db)
        await db.exec('PRAGMA foreign_keys = OFF')
        await db.run(
            "INSERT INTO sessions (id, date, started_at, minimal) VALUES ('s', '2026-01-01', 1, 0)"
        )
        await db.run(
            "INSERT INTO set_logs VALUES ('s', 'sp', 0, 0, 'ghost', 1, 1, 'reps', 'manual', 0, NULL, NULL, 1, 2, 0)"
        )
        const result = await new IntegrityCheck().run(db)
        expect(result.ok).toBe(false)
        const error = result.match({ ok: () => null, err: (e) => e })!
        expect(error.code).toBe('persistence.integrity')
        expect(error.problems).toEqual([
            'set_logs row references missing exercises',
        ])
        await db.close()
    })
})

describe('migration 0002 (adjusted set logs, painful exercises)', () => {
    it('upgrades a v1 database in place, keeping rows and defaulting the new columns', async () => {
        const db = NodeSqliteDatabase.open()
        await new MigrationRunner(YO_MIGRATIONS.slice(0, 1)).migrate(db)
        await db.exec(
            `INSERT INTO exercises (id, name, icon, kind, modality, muscles, equipment, loads, progression, motion_template_id, library_key, archived)
             VALUES ('ex', '이름', 'icon', 'library', 'strength', '[{"group":"quads","weight":1}]', '[]', '[]', '{"repFloor":8,"repCap":15,"timeCapSec":60,"maxSets":5}', NULL, NULL, 0)`
        )
        await db.exec(
            "INSERT INTO sessions (id, date, started_at, minimal) VALUES ('s', '2026-01-01', 1, 0)"
        )
        await db.exec(
            "INSERT INTO set_logs VALUES ('s', 'sp', 0, 0, 'ex', 1, 1, 'reps', 'manual', 0, NULL, NULL, 1, 2)"
        )
        const report = (
            await new MigrationRunner(YO_MIGRATIONS).migrate(db)
        ).unwrap()
        expect(report).toEqual({ from: 1, to: 2, applied: [2] })
        expect(await db.get('SELECT adjusted FROM set_logs')).toEqual({
            adjusted: 0,
        })
        expect(await db.get('SELECT painful_exercises FROM sessions')).toEqual({
            painful_exercises: null,
        })
        await expect(
            db.exec("UPDATE sessions SET painful_exercises = 'not json'")
        ).rejects.toThrow(/CHECK constraint/)
        await db.close()
    })
})
