import type { SqlDatabase, SqlRow, SqlValue } from '../sql/sql-database'

/** Stays well under SQLite's historic 999 bound-parameter limit. */
const CHUNK = 500

/**
 * Runs `SELECT … WHERE <column> IN (…)` for many keys in bounded chunks.
 * `sql` must contain a single `(%IN%)` placeholder.
 */
export async function selectIn(
    db: SqlDatabase,
    sql: string,
    keys: readonly SqlValue[]
): Promise<SqlRow[]> {
    const rows: SqlRow[] = []
    for (let i = 0; i < keys.length; i += CHUNK) {
        const chunk = keys.slice(i, i + CHUNK)
        rows.push(
            ...(await db.all(
                sql.replace('%IN%', chunk.map(() => '?').join(', ')),
                chunk
            ))
        )
    }
    return rows
}

/** Groups rows by a string column, keeping their order. */
export function groupBy(
    rows: readonly SqlRow[],
    column: string
): Map<string, SqlRow[]> {
    const groups = new Map<string, SqlRow[]>()
    for (const row of rows) {
        const key = String(row[column])
        const group = groups.get(key)
        if (group) group.push(row)
        else groups.set(key, [row])
    }
    return groups
}
