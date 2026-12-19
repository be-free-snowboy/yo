import { describe, expect, it } from 'vitest'
import { SerializedDatabase } from '../sql/serialized-database'
import type { RunResult, SqlParams, SqlRow } from '../sql/sql-database'
import type { SqlDriver } from '../sql/sql-driver'
import { SavepointTransaction } from '../sql/transaction-boundary'

/** Records statements; fails the ones matching `failOn`. */
class FakeDriver implements SqlDriver {
    readonly log: string[] = []
    constructor(private readonly failOn: RegExp[] = []) {}
    private record(sql: string) {
        this.log.push(sql)
        if (this.failOn.some((p) => p.test(sql)))
            return Promise.reject(new Error(`failed: ${sql}`))
        return Promise.resolve()
    }
    exec(sql: string): Promise<void> {
        return this.record(sql)
    }
    async run(sql: string, _params: SqlParams): Promise<RunResult> {
        await this.record(sql)
        return { changes: 0, lastInsertRowId: 0 }
    }
    async get(sql: string): Promise<SqlRow | undefined> {
        await this.record(sql)
        return { sql }
    }
    async all(sql: string): Promise<SqlRow[]> {
        await this.record(sql)
        return []
    }
}

describe('SerializedDatabase', () => {
    it('brackets transactions with BEGIN IMMEDIATE/COMMIT and nests savepoints by depth', async () => {
        const driver = new FakeDriver()
        const db = new SerializedDatabase(driver)
        await db.transaction(async (tx) => {
            await tx.run('A')
            await tx.transaction(async (inner) => {
                await inner.get('B')
                await inner.transaction(async (deep) => {
                    await deep.all('C')
                })
            })
            await tx.transaction(async (inner) => inner.exec('D'))
        })
        expect(driver.log).toEqual([
            'BEGIN IMMEDIATE',
            'A',
            'SAVEPOINT yo_sp_1',
            'B',
            'SAVEPOINT yo_sp_2',
            'C',
            'RELEASE yo_sp_2',
            'RELEASE yo_sp_1',
            'SAVEPOINT yo_sp_1',
            'D',
            'RELEASE yo_sp_1',
            'COMMIT',
        ])
    })

    it('rolls a savepoint back and releases it on failure', async () => {
        const driver = new FakeDriver()
        const db = new SerializedDatabase(driver)
        await expect(
            db.transaction(async (tx) =>
                tx.transaction(async () => {
                    throw new Error('x')
                })
            )
        ).rejects.toThrow('x')
        expect(driver.log).toEqual([
            'BEGIN IMMEDIATE',
            'SAVEPOINT yo_sp_1',
            'ROLLBACK TO yo_sp_1',
            'RELEASE yo_sp_1',
            'ROLLBACK',
        ])
    })

    it('rolls back when COMMIT fails and reports the commit error', async () => {
        const driver = new FakeDriver([/^COMMIT$/])
        const db = new SerializedDatabase(driver)
        await expect(db.transaction(async () => 1)).rejects.toThrow(
            'failed: COMMIT'
        )
        expect(driver.log).toEqual(['BEGIN IMMEDIATE', 'COMMIT', 'ROLLBACK'])
    })

    it('keeps the original error when the rollback itself fails', async () => {
        const driver = new FakeDriver([/^ROLLBACK$/])
        const db = new SerializedDatabase(driver)
        await expect(
            db.transaction(async () => {
                throw new Error('original')
            })
        ).rejects.toThrow('original')
    })

    it('runs queued statements in call order', async () => {
        const driver = new FakeDriver()
        const db = new SerializedDatabase(driver)
        await Promise.all([db.run('1'), db.get('2'), db.all('3'), db.exec('4')])
        expect(driver.log).toEqual(['1', '2', '3', '4'])
    })

    it('rejects invalid savepoint names', () => {
        expect(() => new SavepointTransaction('x; DROP TABLE t')).toThrow(
            RangeError
        )
    })
})
