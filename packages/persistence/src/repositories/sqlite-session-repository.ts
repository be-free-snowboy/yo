import type { SessionRepository } from '@yo/application'
import type { LocalDate, Session, SessionId } from '@yo/domain'
import type { SqlDatabase, SqlRow } from '../sql/sql-database'
import { groupBy, selectIn } from './batch'
import { SessionRows } from './rows/session-rows'

/** Workout sessions with their set logs, saved and loaded as one aggregate. */
export class SqliteSessionRepository implements SessionRepository {
    private readonly rows = new SessionRows()

    constructor(private readonly db: SqlDatabase) {}

    async get(id: SessionId): Promise<Session | undefined> {
        const row = await this.db.get('SELECT * FROM sessions WHERE id = ?', [
            id,
        ])
        return row && (await this.hydrate([row]))[0]
    }

    async between(start: LocalDate, end: LocalDate): Promise<Session[]> {
        const rows = await this.db.all(
            'SELECT * FROM sessions WHERE date >= ? AND date <= ? ORDER BY date, started_at, id',
            [start.toString(), end.toString()]
        )
        return this.hydrate(rows)
    }

    /** The most recently started session that was never finished. */
    async unfinished(): Promise<Session | undefined> {
        const row = await this.db.get(
            'SELECT * FROM sessions WHERE ended_at IS NULL ORDER BY started_at DESC, id DESC LIMIT 1'
        )
        return row && (await this.hydrate([row]))[0]
    }

    /** Every session, oldest first (backups). */
    async all(): Promise<Session[]> {
        return this.hydrate(
            await this.db.all(
                'SELECT * FROM sessions ORDER BY date, started_at, id'
            )
        )
    }

    /** Upserts the session and replaces its set logs, atomically. */
    async save(session: Session): Promise<void> {
        await this.db.transaction(async (tx) => {
            const s = this.rows.sessions
            await tx.run(s.upsert(['id']), s.values(this.rows.toRow(session)))
            await tx.run('DELETE FROM set_logs WHERE session_id = ?', [
                session.id,
            ])
            const insert = this.rows.logs.insert()
            for (const params of this.rows.logParams(session))
                await tx.run(insert, params)
        })
    }

    private async hydrate(rows: readonly SqlRow[]): Promise<Session[]> {
        const logs = groupBy(
            await selectIn(
                this.db,
                'SELECT * FROM set_logs WHERE session_id IN (%IN%) ORDER BY session_id, position',
                rows.map((row) => row.id ?? null)
            ),
            'session_id'
        )
        return rows.map((row) =>
            this.rows.fromRows(row, logs.get(String(row.id)) ?? [])
        )
    }
}
