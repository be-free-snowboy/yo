import {
    ExpoSqliteDriver,
    type ExpoSqliteConnection,
} from '../sqlite/expo-sqlite-driver'

describe('ExpoSqliteDriver', () => {
    it('maps expo-sqlite results onto the SqlDriver contract', async () => {
        const calls: unknown[][] = []
        const connection = {
            execAsync: async (sql: string) => void calls.push(['exec', sql]),
            runAsync: async (sql: string, params: unknown) => {
                calls.push(['run', sql, params])
                return { changes: 2, lastInsertRowId: 7 }
            },
            getFirstAsync: async () => null,
            getAllAsync: async () => [{ id: 'a' }],
        } as unknown as ExpoSqliteConnection
        const driver = new ExpoSqliteDriver(connection)
        await driver.exec('PRAGMA foreign_keys = ON')
        const blob = new Uint8Array([1, 2])
        await expect(
            driver.run('INSERT', ['x', 1, null, blob])
        ).resolves.toEqual({
            changes: 2,
            lastInsertRowId: 7,
        })
        await expect(driver.get('SELECT', [])).resolves.toBeUndefined()
        await expect(driver.all('SELECT', [])).resolves.toEqual([{ id: 'a' }])
        expect(calls[1]).toEqual(['run', 'INSERT', ['x', 1, null, blob]])
    })
})
