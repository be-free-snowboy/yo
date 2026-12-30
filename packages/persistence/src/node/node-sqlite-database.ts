import { DatabaseSync } from 'node:sqlite'
import { SerializedDatabase } from '../sql/serialized-database'
import { NodeSqliteDriver } from './node-sqlite-driver'

/**
 * `SqlDatabase` on Node's built-in SQLite. Used by tests, tooling and the headless
 * end-to-end suite; the app uses the expo-sqlite adapter with identical semantics.
 */
export class NodeSqliteDatabase extends SerializedDatabase {
    private constructor(private readonly nodeDriver: NodeSqliteDriver) {
        super(nodeDriver)
    }

    /** Opens (creating if needed) a database file, or `':memory:'`. */
    static open(location = ':memory:'): NodeSqliteDatabase {
        return new NodeSqliteDatabase(
            new NodeSqliteDriver(new DatabaseSync(location))
        )
    }

    /** Waits for queued statements, then closes the connection. */
    async close(): Promise<void> {
        await this.finish()
        this.nodeDriver.close()
    }
}
