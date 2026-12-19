import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { InvariantViolation } from '@yo/domain'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { NodeSqliteDatabase } from '../node'

describe('NodeSqliteDatabase', () => {
    let db: NodeSqliteDatabase

    beforeEach(async () => {
        db = NodeSqliteDatabase.open()
        await db.exec(
            'CREATE TABLE t (id INTEGER PRIMARY KEY, label TEXT, n REAL, b BLOB) STRICT'
        )
    })
    afterEach(async () => {
        await db.close()
    })

    const count = async (target = db) =>
        (await target.get<{ c: number }>('SELECT COUNT(*) AS c FROM t'))!.c

    it('binds and returns every SqlValue type', async () => {
        const blob = new Uint8Array([0, 255, 1, 128])
        const result = await db.run(
            'INSERT INTO t (label, n, b) VALUES (?, ?, ?)',
            ['한국어 ✓', 1.5, blob]
        )
        expect(result).toEqual({ changes: 1, lastInsertRowId: 1 })
        await db.run('INSERT INTO t (label, n, b) VALUES (?, ?, ?)', [
            null,
            -0.25,
            null,
        ])
        const rows = await db.all<{
            label: string | null
            n: number
            b: Uint8Array | null
        }>('SELECT label, n, b FROM t ORDER BY id')
        expect(rows[0]!.label).toBe('한국어 ✓')
        expect(rows[0]!.n).toBe(1.5)
        expect([...rows[0]!.b!]).toEqual([...blob])
        expect(rows[1]).toEqual({ label: null, n: -0.25, b: null })
        expect(await db.get('SELECT * FROM t WHERE id = ?', [99])).toBe(
            undefined
        )
    })

    it('rejects (does not throw synchronously) on SQL errors', async () => {
        const pending = db.run('INSERT INTO missing VALUES (1)')
        await expect(pending).rejects.toThrow(/no such table/)
        await expect(db.get('SELEC 1')).rejects.toThrow(/syntax error/)
        await expect(db.all('SELEC 1')).rejects.toThrow(/syntax error/)
        await expect(db.exec('SELEC 1')).rejects.toThrow(/syntax error/)
    })

    it('commits a transaction and returns its value', async () => {
        const value = await db.transaction(async (tx) => {
            await tx.run('INSERT INTO t (label) VALUES (?)', ['a'])
            return 42
        })
        expect(value).toBe(42)
        expect(await count()).toBe(1)
    })

    it('rolls back everything when the work throws', async () => {
        await expect(
            db.transaction(async (tx) => {
                await tx.run('INSERT INTO t (label) VALUES (?)', ['a'])
                throw new Error('boom')
            })
        ).rejects.toThrow('boom')
        expect(await count()).toBe(0)
    })

    it('nests with savepoints: an inner failure caught by the outer work rolls back only the inner part', async () => {
        await db.transaction(async (tx) => {
            await tx.run('INSERT INTO t (label) VALUES (?)', ['outer'])
            await tx
                .transaction(async (inner) => {
                    await inner.run('INSERT INTO t (label) VALUES (?)', [
                        'inner',
                    ])
                    await inner.transaction(async (deepest) => {
                        await deepest.run('INSERT INTO t (label) VALUES (?)', [
                            'deepest',
                        ])
                    })
                    throw new Error('inner failed')
                })
                .catch(() => undefined)
            await tx.transaction(async (inner) => {
                await inner.run('INSERT INTO t (label) VALUES (?)', ['kept'])
            })
        })
        const labels = await db.all<{ label: string }>(
            'SELECT label FROM t ORDER BY id'
        )
        expect(labels.map((r) => r.label)).toEqual(['outer', 'kept'])
    })

    it('an inner failure that propagates rolls back the whole transaction', async () => {
        await expect(
            db.transaction(async (tx) => {
                await tx.run('INSERT INTO t (label) VALUES (?)', ['outer'])
                await tx.transaction(async () => {
                    throw new Error('inner')
                })
            })
        ).rejects.toThrow('inner')
        expect(await count()).toBe(0)
    })

    it('serializes: statements on the database wait for an open transaction', async () => {
        const order: string[] = []
        let release!: () => void
        const gate = new Promise<void>((resolve) => (release = resolve))
        const tx = db.transaction(async (handle) => {
            await handle.run('INSERT INTO t (label) VALUES (?)', ['tx'])
            order.push('tx-insert')
            await gate
            order.push('tx-end')
            throw new Error('rollback')
        })
        const outside = db
            .run('INSERT INTO t (label) VALUES (?)', ['outside'])
            .then(() => order.push('outside-insert'))
        await new Promise((resolve) => setTimeout(resolve, 10))
        expect(order).toEqual(['tx-insert'])
        release()
        await expect(tx).rejects.toThrow('rollback')
        await outside
        expect(order).toEqual(['tx-insert', 'tx-end', 'outside-insert'])
        // The outside insert was not swept into (and rolled back with) the transaction.
        const labels = await db.all<{ label: string }>('SELECT label FROM t')
        expect(labels.map((r) => r.label)).toEqual(['outside'])
    })

    it('runs concurrent transactions one after another', async () => {
        await Promise.all(
            Array.from({ length: 5 }, (_, i) =>
                db.transaction(async (tx) => {
                    await tx.run('INSERT INTO t (label) VALUES (?)', [`a${i}`])
                    await Promise.resolve()
                    await tx.run('INSERT INTO t (label) VALUES (?)', [`b${i}`])
                })
            )
        )
        const labels = (
            await db.all<{ label: string }>('SELECT label FROM t ORDER BY id')
        ).map((r) => r.label)
        expect(labels).toEqual(
            [0, 1, 2, 3, 4].flatMap((i) => [`a${i}`, `b${i}`])
        )
    })

    it('includes statements fired without await before the transaction commits', async () => {
        await db.transaction(async (tx) => {
            void tx.run('INSERT INTO t (label) VALUES (?)', ['fire-and-forget'])
        })
        expect(await count()).toBe(1)
    })

    it('refuses a transaction handle after its transaction ended', async () => {
        let leaked:
            | Parameters<Parameters<typeof db.transaction>[0]>[0]
            | undefined
        await db.transaction(async (tx) => {
            leaked = tx
        })
        await expect(leaked!.run('SELECT 1')).rejects.toBeInstanceOf(
            InvariantViolation
        )
        await expect(leaked!.get('SELECT 1')).rejects.toThrow(
            /after its transaction ended/
        )
    })

    it('rolls back when COMMIT fails on a deferred foreign key', async () => {
        await db.exec('PRAGMA foreign_keys = ON')
        await db.exec(
            'CREATE TABLE parent (id TEXT PRIMARY KEY); CREATE TABLE child (pid TEXT REFERENCES parent (id) DEFERRABLE INITIALLY DEFERRED)'
        )
        await expect(
            db.transaction(async (tx) => {
                await tx.run('INSERT INTO t (label) VALUES (?)', ['x'])
                await tx.run('INSERT INTO child (pid) VALUES (?)', ['nope'])
            })
        ).rejects.toThrow(/FOREIGN KEY/)
        expect(await count()).toBe(0)
        // The connection is usable again (no transaction left open).
        await db.transaction(async (tx) => {
            await tx.run('INSERT INTO parent (id) VALUES (?)', ['p'])
            await tx.run('INSERT INTO child (pid) VALUES (?)', ['p'])
        })
        expect(
            (await db.get<{ c: number }>('SELECT COUNT(*) AS c FROM child'))!.c
        ).toBe(1)
    })

    it('refuses statements after close', async () => {
        const other = NodeSqliteDatabase.open()
        await other.close()
        await expect(other.run('SELECT 1')).rejects.toThrow(/closed/)
    })
})

describe('NodeSqliteDatabase on a file', () => {
    let dir: string
    beforeEach(() => {
        dir = mkdtempSync(join(tmpdir(), 'yo-persistence-'))
    })
    afterEach(() => {
        rmSync(dir, { recursive: true, force: true })
    })

    it('persists committed data across connections', async () => {
        const path = join(dir, 'yo.db')
        const first = NodeSqliteDatabase.open(path)
        await first.exec('CREATE TABLE kv (k TEXT PRIMARY KEY, v TEXT)')
        await first.transaction(async (tx) => {
            await tx.run('INSERT INTO kv VALUES (?, ?)', ['a', '1'])
        })
        await first
            .transaction(async (tx) => {
                await tx.run('INSERT INTO kv VALUES (?, ?)', ['b', '2'])
                throw new Error('abort')
            })
            .catch(() => undefined)
        await first.close()

        const second = NodeSqliteDatabase.open(path)
        expect(await second.all('SELECT k, v FROM kv')).toEqual([
            { k: 'a', v: '1' },
        ])
        await second.close()
    })
})
