import type { SettingsStore } from '@yo/application'
import { InvariantViolation } from '@yo/domain'
import { SecretKeyPolicy } from '../secret-key-policy'
import type { SqlDatabase } from '../sql/sql-database'

/**
 * Key/value application settings. Keys that look like credentials are refused
 * (programmer error): secrets belong in the OS secure store (Yo invariant 1).
 */
export class SqliteSettingsStore implements SettingsStore {
    constructor(
        private readonly db: SqlDatabase,
        private readonly secrets: SecretKeyPolicy = new SecretKeyPolicy()
    ) {}

    async get(key: string): Promise<string | undefined> {
        const row = await this.db.get<{ value: string }>(
            'SELECT value FROM settings WHERE key = ?',
            [key]
        )
        return row?.value
    }

    async set(key: string, value: string): Promise<void> {
        if (this.secrets.isSecret(key))
            throw new InvariantViolation(
                `Setting "${key}" looks like a credential; store it in the SecretStore`
            )
        await this.db.run(
            'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value',
            [key, value]
        )
    }

    async delete(key: string): Promise<void> {
        await this.db.run('DELETE FROM settings WHERE key = ?', [key])
    }

    /** Every non-secret setting, by key (backups). */
    async entries(): Promise<{ key: string; value: string }[]> {
        const rows = await this.db.all<{ key: string; value: string }>(
            'SELECT key, value FROM settings ORDER BY key'
        )
        return rows.filter((row) => !this.secrets.isSecret(row.key))
    }
}
