import {
    ManualClock,
    createTestApplication,
    type TestApplication,
} from '@yo/application/testing'
import type { LlmClientFactory, Repositories } from '@yo/application'
import { asId, type Id, type IdGenerator } from '@yo/domain'
import {
    MigrationRunner,
    SqliteBackupStore,
    SqliteUnitOfWork,
    YO_MIGRATIONS,
    createRepositories,
} from '@yo/persistence'
import { NodeSqliteDatabase } from '@yo/persistence/node'

/**
 * Ids as a device makes them: unique per install (the app uses random UUIDs), so a
 * restored backup on a second phone never collides with that phone's own new rows.
 */
export class DeviceIds implements IdGenerator {
    private counter = 0

    constructor(private readonly device: string) {}

    next<Brand extends string>(prefix: string): Id<Brand> {
        this.counter += 1
        return asId<Brand>(`${prefix}-${this.device}-${this.counter}`)
    }
}

export interface PhoneOptions {
    /** A name for the install, used in its ids. */
    readonly name?: string
    /** Local date and time the phone's clock starts at (Seoul, +09:00). */
    readonly date: string
    readonly time?: string
    /** The connected AI provider's client (a fake in these journeys). */
    readonly llm?: LlmClientFactory
}

/**
 * One phone: a real migrated SQLite database (`node:sqlite`), a wall clock the journey
 * moves day by day, and the application composed over them exactly as the app's
 * composition root does (`createYoApplication`), with recording fakes only for the
 * device ports (audio, notifications, Live Activity, camera, secure store, files).
 *
 * `restart()` is the OS killing the app: a new process over the same database, clock
 * and secure store, with nothing kept in memory.
 */
export class Phone {
    readonly clock: ManualClock
    readonly ids: IdGenerator
    /** Repositories read straight from this phone's database (what is stored). */
    readonly stored: Repositories
    private current: TestApplication

    private constructor(
        readonly db: NodeSqliteDatabase,
        private readonly options: PhoneOptions
    ) {
        this.clock = ManualClock.at(options.date, options.time ?? '09:00')
        this.ids = new DeviceIds(options.name ?? 'phone')
        this.stored = createRepositories(db)
        this.current = this.boot()
    }

    static async open(options: PhoneOptions): Promise<Phone> {
        const db = NodeSqliteDatabase.open(':memory:')
        ;(await new MigrationRunner(YO_MIGRATIONS).migrate(db)).unwrap()
        return new Phone(db, options)
    }

    /** The running app process (use cases + its device fakes). */
    get process(): TestApplication {
        return this.current
    }

    get app(): TestApplication['app'] {
        return this.current.app
    }

    /** The OS kills the app; the user opens it again. The secure store survives. */
    restart(): TestApplication {
        const secrets = this.current.secrets
        this.current = this.boot()
        for (const [key, value] of secrets.values)
            this.current.secrets.values.set(key, value)
        return this.current
    }

    /** Moves the wall clock to a local date and time. */
    at(date: string, time = '09:00'): void {
        this.clock.setLocal(date, time)
    }

    async close(): Promise<void> {
        await this.db.close()
    }

    private boot(): TestApplication {
        return createTestApplication({
            clock: this.clock,
            ids: this.ids,
            storage: {
                repos: createRepositories(this.db),
                uow: new SqliteUnitOfWork(this.db),
            },
            backupStore: new SqliteBackupStore(this.db, this.clock),
            ...(this.options.llm ? { llm: this.options.llm } : {}),
        })
    }
}
