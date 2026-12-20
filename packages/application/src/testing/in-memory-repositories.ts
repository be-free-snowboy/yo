import {
    GoalHistory,
    type ActionPlan,
    type ActionPlanId,
    type Exercise,
    type ExerciseId,
    type LocalDate,
    type MotionTemplate,
    type PlanId,
    type Session,
    type SessionId,
    type SetPiece,
    type SetPieceId,
    type TemplateId,
    type UserProfile,
    type WeekPlan,
} from '@yo/domain'
import type {
    ActionPlanRepository,
    ExerciseRepository,
    MotionTemplateRepository,
    ProfileRepository,
    Repositories,
    SessionRepository,
    SetPieceRepository,
    SettingsStore,
    UnitOfWork,
    WeekPlanRepository,
} from '../ports/repositories'

/** All rows of the fake database; entities are immutable, so a copy of the maps is a snapshot. */
interface Tables {
    exercises: Map<ExerciseId, { exercise: Exercise; archived: boolean }>
    templates: Map<TemplateId, MotionTemplate>
    setPieces: Map<SetPieceId, SetPiece>
    plans: Map<PlanId, WeekPlan>
    sessions: Map<SessionId, Session>
    profile: UserProfile | undefined
    actionPlans: Map<ActionPlanId, ActionPlan>
    settings: Map<string, string>
}

const empty = (): Tables => ({
    exercises: new Map(),
    templates: new Map(),
    setPieces: new Map(),
    plans: new Map(),
    sessions: new Map(),
    profile: undefined,
    actionPlans: new Map(),
    settings: new Map(),
})

const copy = (t: Tables): Tables => ({
    exercises: new Map(t.exercises),
    templates: new Map(t.templates),
    setPieces: new Map(t.setPieces),
    plans: new Map(t.plans),
    sessions: new Map(t.sessions),
    profile: t.profile,
    actionPlans: new Map(t.actionPlans),
    settings: new Map(t.settings),
})

/** The shared fake database behind the root repositories and every transaction. */
class Store {
    tables: Tables = empty()
    writes = 0
    openTransactions = 0
}

/**
 * In-memory repositories with the same contracts as the SQLite ones: goal versions are
 * immutable, one proposed/active plan per week, archived exercises stay readable by id.
 * Every write is counted so tests can assert crash-safety ("persisted after each set").
 *
 * Like the serialized SQLite connection, the root repositories cannot be used while a
 * unit of work is open (on the device that call would wait for the transaction forever):
 * here it throws, so a use case that reads `deps.repos` inside `uow.run` fails its test.
 */
export class InMemoryRepositories implements Repositories {
    private readonly store: Store

    constructor(
        store?: Store,
        private readonly scope: 'root' | 'transaction' = 'root'
    ) {
        this.store = store ?? new Store()
    }

    /** Number of `save`/`set`/`delete`/`archive` calls, for assertions. */
    get writes(): number {
        return this.store.writes
    }

    private get tables(): Tables {
        if (this.scope === 'root' && this.store.openTransactions > 0)
            throw new Error(
                'Root repositories used inside a unit of work: use the repositories passed to run() (this would deadlock on SQLite)'
            )
        return this.store.tables
    }

    private set tables(tables: Tables) {
        this.store.tables = tables
    }

    /** Repositories bound to an open unit of work. */
    transactional(): InMemoryRepositories {
        return new InMemoryRepositories(this.store, 'transaction')
    }

    /** @internal */
    begin(): Tables {
        this.store.openTransactions++
        return copy(this.store.tables)
    }

    /** @internal */
    end(rollbackTo?: Tables): void {
        this.store.openTransactions--
        if (rollbackTo) this.store.tables = copy(rollbackTo)
    }

    readonly exercises: ExerciseRepository = {
        get: async (id) => this.tables.exercises.get(id)?.exercise,
        list: async () =>
            [...this.tables.exercises.values()]
                .filter((r) => !r.archived)
                .map((r) => r.exercise)
                .toSorted(
                    (a, b) =>
                        a.name.localeCompare(b.name) || a.id.localeCompare(b.id)
                ),
        save: async (exercise) => {
            this.store.writes++
            const archived =
                this.tables.exercises.get(exercise.id)?.archived ?? false
            this.tables.exercises.set(exercise.id, { exercise, archived })
        },
        archive: async (id) => {
            this.store.writes++
            const row = this.tables.exercises.get(id)
            if (row) this.tables.exercises.set(id, { ...row, archived: true })
        },
    }

    readonly templates: MotionTemplateRepository = {
        get: async (id) => this.tables.templates.get(id),
        latestFor: async (exerciseId) =>
            [...this.tables.templates.values()]
                .filter((t) => t.exerciseId === exerciseId)
                .toSorted((a, b) => b.version - a.version)[0],
        save: async (template) => {
            this.store.writes++
            this.tables.templates.set(template.id, template)
        },
    }

    readonly setPieces: SetPieceRepository = {
        get: async (id) => this.tables.setPieces.get(id),
        historyFor: async (exerciseId) =>
            new GoalHistory(
                exerciseId,
                [...this.tables.setPieces.values()].filter(
                    (p) => p.exerciseId === exerciseId
                )
            ),
        currentAt: async (date) => {
            const out: SetPiece[] = []
            const ids = new Set(
                [...this.tables.setPieces.values()].map((p) => p.exerciseId)
            )
            for (const id of ids) {
                const current = (await this.setPieces.historyFor(id)).currentAt(
                    date
                )
                if (current) out.push(current)
            }
            return out
        },
        save: async (piece) => {
            this.store.writes++
            const existing = this.tables.setPieces.get(piece.id)
            if (
                existing &&
                JSON.stringify(existing.toProps()) !==
                    JSON.stringify(piece.toProps())
            )
                throw new Error(`Goal version ${piece.id} is immutable`)
            // Like SQLite's UNIQUE (exercise_id, revision) (trial #4, E2).
            for (const other of this.tables.setPieces.values())
                if (
                    other.id !== piece.id &&
                    other.exerciseId === piece.exerciseId &&
                    other.revision === piece.revision
                )
                    throw new Error(
                        `UNIQUE constraint failed: set_pieces.exercise_id, set_pieces.revision (${piece.id})`
                    )
            this.tables.setPieces.set(piece.id, piece)
        },
    }

    readonly plans: WeekPlanRepository = {
        get: async (id) => this.tables.plans.get(id),
        activeOn: async (date) =>
            this.planList()
                .filter(
                    (p) =>
                        p.status === 'active' &&
                        !p.weekStart.isAfter(date) &&
                        !p.weekStart.isBefore(date.addDays(-6))
                )
                .toSorted((a, b) => b.weekStart.compare(a.weekStart))[0],
        confirmedFrom: async (date) =>
            this.planList().filter((p) =>
                p.status === 'active'
                    ? !p.weekEnd.isBefore(date)
                    : p.status === 'archived' && p.contains(date)
            ),
        proposedFor: async (weekStart) =>
            this.planList().find(
                (p) => p.status === 'proposed' && p.weekStart.equals(weekStart)
            ),
        between: async (start, end) =>
            start.isAfter(end)
                ? []
                : this.planList().filter(
                      (p) =>
                          !p.weekStart.isAfter(end) &&
                          !p.weekStart.isBefore(start.addDays(-6))
                  ),
        save: async (plan) => {
            this.store.writes++
            if (plan.status !== 'archived') {
                const clash = this.planList().find(
                    (p) =>
                        p.id !== plan.id &&
                        p.status === plan.status &&
                        p.weekStart.equals(plan.weekStart)
                )
                if (clash)
                    throw new Error(
                        `Week ${plan.weekStart.toString()} already has a ${plan.status} plan`
                    )
            }
            this.tables.plans.set(plan.id, plan)
        },
    }

    readonly sessions: SessionRepository = {
        get: async (id) => this.tables.sessions.get(id),
        between: async (start: LocalDate, end: LocalDate) =>
            [...this.tables.sessions.values()]
                .filter((s) => s.date.isWithin(start, end))
                .toSorted(
                    (a, b) =>
                        a.date.compare(b.date) ||
                        a.startedAt - b.startedAt ||
                        a.id.localeCompare(b.id)
                ),
        unfinished: async () =>
            [...this.tables.sessions.values()]
                .filter((s) => !s.isFinished)
                .toSorted((a, b) => b.startedAt - a.startedAt)[0],
        save: async (session) => {
            this.store.writes++
            this.tables.sessions.set(session.id, session)
        },
    }

    readonly profile: ProfileRepository = {
        get: async () => this.tables.profile,
        save: async (profile) => {
            this.store.writes++
            this.tables.profile = profile
        },
    }

    readonly actionPlans: ActionPlanRepository = {
        list: async () =>
            [...this.tables.actionPlans.values()].toSorted((a, b) =>
                a.id.localeCompare(b.id)
            ),
        save: async (plan) => {
            this.store.writes++
            this.tables.actionPlans.set(plan.id, plan)
        },
        delete: async (id) => {
            this.store.writes++
            this.tables.actionPlans.delete(id)
        },
    }

    readonly settings: SettingsStore = {
        get: async (key) => this.tables.settings.get(key),
        set: async (key, value) => {
            this.store.writes++
            this.tables.settings.set(key, value)
        },
        delete: async (key) => {
            this.store.writes++
            this.tables.settings.delete(key)
        },
    }

    /** Every plan (tests). */
    allPlans(): WeekPlan[] {
        return this.planList()
    }

    /** Every goal version (tests). */
    allSetPieces(): SetPiece[] {
        return [...this.tables.setPieces.values()]
    }

    private planList(): WeekPlan[] {
        return [...this.tables.plans.values()].toSorted(
            (a, b) =>
                a.weekStart.compare(b.weekStart) || a.id.localeCompare(b.id)
        )
    }
}

/** Atomic like the SQLite unit of work: a failure restores the snapshot taken before. */
export class InMemoryUnitOfWork implements UnitOfWork {
    /** Committed and rolled-back runs, for assertions. */
    commits = 0
    rollbacks = 0

    constructor(private readonly repos: InMemoryRepositories) {}

    async run<T>(work: (repos: Repositories) => Promise<T>): Promise<T> {
        const before = this.repos.begin()
        try {
            const result = await work(this.repos.transactional())
            this.repos.end()
            this.commits++
            return result
        } catch (error) {
            this.repos.end(before)
            this.rollbacks++
            throw error
        }
    }
}
