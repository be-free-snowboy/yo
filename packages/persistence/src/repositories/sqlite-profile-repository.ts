import type { ProfileRepository } from '@yo/application'
import type { UserProfile } from '@yo/domain'
import type { SqlDatabase } from '../sql/sql-database'
import { ProfileRows } from './rows/profile-rows'

/** The single user profile. */
export class SqliteProfileRepository implements ProfileRepository {
    private readonly rows = new ProfileRows()

    constructor(private readonly db: SqlDatabase) {}

    async get(): Promise<UserProfile | undefined> {
        const row = await this.db.get('SELECT * FROM profile WHERE id = ?', [
            ProfileRows.ROW_ID,
        ])
        return row && this.rows.fromRow(row)
    }

    async save(profile: UserProfile): Promise<void> {
        const s = this.rows.statements
        await this.db.run(s.upsert(['id']), s.values(this.rows.toRow(profile)))
    }
}
