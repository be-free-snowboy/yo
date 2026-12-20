import type {
    ActionPlan,
    ActionPlanId,
    Exercise,
    ExerciseId,
    GoalHistory,
    LocalDate,
    MotionTemplate,
    PlanId,
    Session,
    SessionId,
    SetPiece,
    SetPieceId,
    TemplateId,
    UserProfile,
    WeekPlan,
} from '@yo/domain'

/**
 * Persistence ports. Implemented by `@yo/persistence` over SQLite and by in-memory
 * fakes in tests. All methods are async because the device database is.
 * Repositories return fully validated domain objects (rehydration goes through the
 * entities' `create`/`restore`), so corrupt rows surface as errors at the boundary.
 */
export interface ExerciseRepository {
    get(id: ExerciseId): Promise<Exercise | undefined>
    list(): Promise<Exercise[]>
    save(exercise: Exercise): Promise<void>
    /** Archives the exercise; history (set logs, goals) is kept for reports. */
    archive(id: ExerciseId): Promise<void>
}

export interface MotionTemplateRepository {
    get(id: TemplateId): Promise<MotionTemplate | undefined>
    /** Highest version for the exercise. */
    latestFor(exerciseId: ExerciseId): Promise<MotionTemplate | undefined>
    save(template: MotionTemplate): Promise<void>
}

export interface SetPieceRepository {
    get(id: SetPieceId): Promise<SetPiece | undefined>
    /** Every goal version of one exercise (Yo invariant 4). */
    historyFor(exerciseId: ExerciseId): Promise<GoalHistory>
    /** Goal versions in effect on `date` for every exercise that has one. */
    currentAt(date: LocalDate): Promise<SetPiece[]>
    save(setPiece: SetPiece): Promise<void>
}

export interface WeekPlanRepository {
    get(id: PlanId): Promise<WeekPlan | undefined>
    /** The active plan whose week contains `date`, if any. */
    activeOn(date: LocalDate): Promise<WeekPlan | undefined>
    /** Confirmed plans covering `date` and future active plans, earliest first. */
    confirmedFrom(date: LocalDate): Promise<WeekPlan[]>
    /** The proposal waiting for the user's decision for the week starting `weekStart`. */
    proposedFor(weekStart: LocalDate): Promise<WeekPlan | undefined>
    /** Plans whose week overlaps [start, end], oldest first. */
    between(start: LocalDate, end: LocalDate): Promise<WeekPlan[]>
    save(plan: WeekPlan): Promise<void>
}

export interface SessionRepository {
    get(id: SessionId): Promise<Session | undefined>
    /** Sessions dated within [start, end], oldest first. */
    between(start: LocalDate, end: LocalDate): Promise<Session[]>
    /** The session still running (not finished), if the app was interrupted. */
    unfinished(): Promise<Session | undefined>
    save(session: Session): Promise<void>
}

export interface ProfileRepository {
    get(): Promise<UserProfile | undefined>
    save(profile: UserProfile): Promise<void>
}

export interface ActionPlanRepository {
    list(): Promise<ActionPlan[]>
    save(plan: ActionPlan): Promise<void>
    delete(id: ActionPlanId): Promise<void>
}

/** Small, typed application settings (policy overrides, AI provider choice, …). */
export interface SettingsStore {
    get(key: string): Promise<string | undefined>
    set(key: string, value: string): Promise<void>
    delete(key: string): Promise<void>
}

export interface Repositories {
    readonly exercises: ExerciseRepository
    readonly templates: MotionTemplateRepository
    readonly setPieces: SetPieceRepository
    readonly plans: WeekPlanRepository
    readonly sessions: SessionRepository
    readonly profile: ProfileRepository
    readonly actionPlans: ActionPlanRepository
    readonly settings: SettingsStore
}

/** Runs `work` atomically: every write inside commits together or not at all. */
export interface UnitOfWork {
    run<T>(work: (repos: Repositories) => Promise<T>): Promise<T>
}
