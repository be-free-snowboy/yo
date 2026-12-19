import type { SqlValue } from './sql-database'

/** A row to write, keyed by column name. */
export type RowValues<C extends string> = Readonly<Record<C, SqlValue>>

/** Builds parameterised INSERT / UPSERT statements from a fixed column list. */
export class StatementBuilder<C extends string> {
    /**
     * `placeholders` overrides the `?` of individual columns with an expression that
     * contains exactly one `?` (e.g. `COALESCE(?, X'')`).
     */
    constructor(
        readonly table: string,
        readonly columns: readonly C[],
        private readonly placeholders: Partial<Record<C, string>> = {}
    ) {}

    insert(): string {
        const values = this.columns.map((c) => this.placeholders[c] ?? '?')
        return `INSERT INTO ${this.table} (${this.columns.join(', ')}) VALUES (${values.join(', ')})`
    }

    /**
     * INSERT that updates the existing row on a `key` conflict. Columns in `keep`
     * (and the key itself) are never overwritten by the update.
     */
    upsert(key: readonly C[], keep: readonly C[] = []): string {
        const frozen = new Set<string>([...key, ...keep])
        const updates = this.columns
            .filter((c) => !frozen.has(c))
            .map((c) => `${c} = excluded.${c}`)
        return `${this.insert()} ON CONFLICT (${key.join(', ')}) DO UPDATE SET ${updates.join(', ')}`
    }

    values(row: RowValues<C>): SqlValue[] {
        return this.columns.map((c) => row[c])
    }
}
