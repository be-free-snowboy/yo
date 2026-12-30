import type { Repositories, UnitOfWork } from '@yo/application'
import type { SqlDatabase } from '../sql/sql-database'
import { SqliteActionPlanRepository } from './sqlite-action-plan-repository'
import { SqliteExerciseRepository } from './sqlite-exercise-repository'
import { SqliteMotionTemplateRepository } from './sqlite-motion-template-repository'
import { SqliteProfileRepository } from './sqlite-profile-repository'
import { SqliteSessionRepository } from './sqlite-session-repository'
import { SqliteSetPieceRepository } from './sqlite-set-piece-repository'
import { SqliteSettingsStore } from './sqlite-settings-store'
import { SqliteWeekPlanRepository } from './sqlite-week-plan-repository'

/** The SQLite repositories, all bound to one `SqlDatabase` (or transaction handle). */
export class SqliteRepositories implements Repositories {
    readonly exercises: SqliteExerciseRepository
    readonly templates: SqliteMotionTemplateRepository
    readonly setPieces: SqliteSetPieceRepository
    readonly plans: SqliteWeekPlanRepository
    readonly sessions: SqliteSessionRepository
    readonly profile: SqliteProfileRepository
    readonly actionPlans: SqliteActionPlanRepository
    readonly settings: SqliteSettingsStore

    constructor(db: SqlDatabase) {
        this.exercises = new SqliteExerciseRepository(db)
        this.templates = new SqliteMotionTemplateRepository(db)
        this.setPieces = new SqliteSetPieceRepository(db)
        this.plans = new SqliteWeekPlanRepository(db)
        this.sessions = new SqliteSessionRepository(db)
        this.profile = new SqliteProfileRepository(db)
        this.actionPlans = new SqliteActionPlanRepository(db)
        this.settings = new SqliteSettingsStore(db)
    }
}

/** Factory for the composition root. */
export function createRepositories(db: SqlDatabase): SqliteRepositories {
    return new SqliteRepositories(db)
}

/**
 * `UnitOfWork` over SQLite: `work` receives repositories bound to a single
 * transaction, so all of its writes commit together or not at all. Nested `run`
 * calls from inside `work` must use the repositories they were given.
 */
export class SqliteUnitOfWork implements UnitOfWork {
    constructor(private readonly db: SqlDatabase) {}

    run<T>(work: (repos: Repositories) => Promise<T>): Promise<T> {
        return this.db.transaction((tx) => work(new SqliteRepositories(tx)))
    }
}
