import {
    ExerciseLibrary,
    MotionTemplate,
    Result,
    SetPiece,
    ValidationError,
    WeekPlan,
    Weekdays,
    emptyWeekDays,
    type Exercise,
    type IdGenerator,
    type LibraryEntry,
    type LocalDate,
    type MuscleGroup,
    type SetPieceId,
    type UserProfile,
    type Weekday,
} from '@yo/domain'

/** Movement patterns a balanced beginner week covers. */
interface Slot {
    readonly name: string
    readonly muscles: readonly MuscleGroup[]
    /** Library entries that define the slot by movement pattern, not by muscle. */
    readonly keys?: readonly string[]
}

/**
 * Stepping comes first and is defined by pattern: step-ups are the spec's headline
 * workout, counted by the camera, and a user who owns a step box must get them
 * (trial #2, M10).
 */
const SLOTS: readonly Slot[] = [
    { name: 'stepping', muscles: [], keys: ['step-up', 'march'] },
    { name: 'legs', muscles: ['quads'] },
    { name: 'hips', muscles: ['glutes', 'hamstrings'] },
    { name: 'core', muscles: ['core'] },
    { name: 'push', muscles: ['chest', 'triceps'] },
]

export interface FirstWeek {
    readonly exercises: readonly Exercise[]
    readonly templates: readonly MotionTemplate[]
    readonly setPieces: readonly SetPiece[]
    readonly plan: WeekPlan
}

export interface FirstWeekOptions {
    readonly maxExercises: number
    /** ACSM: 2–3 days per week for beginners. */
    readonly maxDays: number
}

const DEFAULTS: FirstWeekOptions = { maxExercises: 5, maxDays: 3 }

/**
 * Builds the first week from the onboarding answers (spec "처음 시작"): goal, available
 * days, equipment and sore areas → a balanced set of safe library exercises with
 * beginner doses, spread over 2–3 well-spaced training days.
 *
 * Exercises with a starter motion get a starter template so the very first workout can
 * count reps after a 5-rep trial (P1). Exercises loading a sore area are excluded (P3).
 */
export class FirstWeekPlanner {
    private readonly options: FirstWeekOptions

    constructor(
        private readonly library = new ExerciseLibrary(),
        options: Partial<FirstWeekOptions> = {}
    ) {
        this.options = { ...DEFAULTS, ...options }
    }

    /**
     * `startDate` is the onboarding day. The first plan covers the rest of that week
     * (from today, so the first workout can be today) or, when no available day is left
     * in it, the next week; days before `startDate` stay empty, so the first review
     * never counts them as missed (trial #2, M9).
     */
    plan(
        profile: UserProfile,
        startDate: LocalDate,
        ids: IdGenerator
    ): Result<FirstWeek, ValidationError> {
        const thisWeek = startDate.startOfWeek(profile.weekStartsOn)
        const remaining = this.daysFrom(profile, thisWeek, startDate)
        const weekStart = remaining.length > 0 ? thisWeek : thisWeek.addDays(7)
        const trainingDays =
            remaining.length > 0
                ? this.spacedDays(remaining)
                : this.trainingDays(profile.availableDays)
        const entries = this.select(profile)
        if (entries.length === 0) {
            return Result.err(
                new ValidationError(
                    'planner.no_exercises',
                    'No safe exercise matches the equipment and sore areas'
                )
            )
        }
        const exercises: Exercise[] = []
        const templates: MotionTemplate[] = []
        const setPieces: SetPiece[] = []
        for (const entry of entries) {
            const base = this.library.instantiate(entry.key)
            if (!base.ok) return Result.err(base.error)
            const shape = {
                sets: this.sets(entry, profile),
                restSec: entry.dose.restSec,
                validFrom: weekStart,
                source: 'rule' as const,
                reason: '첫 주 시작 목표',
            }
            if (entry.dose.type === 'reps' && entry.starter) {
                const template = MotionTemplate.create({
                    id: ids.next<'MotionTemplate'>('tpl'),
                    exerciseId: base.value.id,
                    version: 1,
                    fps: 30,
                    frames: new Float32Array(0),
                    ...entry.starter,
                })
                if (!template.ok) return Result.err(template.error)
                const exercise = base.value.withMotionTemplate(
                    template.value.id
                )
                const piece = SetPiece.forReps(
                    ids.next<'SetPiece'>('sp'),
                    exercise,
                    entry.dose.amount,
                    shape
                )
                if (!piece.ok) return Result.err(piece.error)
                templates.push(template.value)
                exercises.push(exercise)
                setPieces.push(piece.value)
            } else {
                const seconds =
                    entry.dose.type === 'time'
                        ? entry.dose.amount
                        : Math.round(entry.dose.amount * 3)
                const piece = SetPiece.forTime(
                    ids.next<'SetPiece'>('sp'),
                    base.value,
                    seconds,
                    shape
                )
                if (!piece.ok) return Result.err(piece.error)
                exercises.push(base.value)
                setPieces.push(piece.value)
            }
        }
        const days = emptyWeekDays()
        const pieceIds: SetPieceId[] = setPieces.map((p) => p.id)
        for (const day of trainingDays) days[day] = [...pieceIds]
        const plan = WeekPlan.create({
            id: ids.next<'WeekPlan'>('plan'),
            weekStart,
            days,
            status: 'proposed',
            rationale: `${this.goalLabel(profile)} · 주 ${trainingDays.length}일로 시작해요.`,
        })
        if (!plan.ok) return Result.err(plan.error)
        return Result.ok({ exercises, templates, setPieces, plan: plan.value })
    }

    /** Picks one exercise per movement slot, safest and camera-countable first. */
    select(profile: UserProfile): LibraryEntry[] {
        const maxLevel = profile.goal === 'rehab' ? 1 : 2
        const have = new Set<string>(profile.equipment)
        const sore = new Set<string>(profile.soreAreas)
        const eligible = this.library
            .all()
            .filter(
                (e) => e.goals.includes(profile.goal) && e.level <= maxLevel
            )
            .filter((e) => e.equipment.every((item) => have.has(item)))
            .filter((e) => !e.loads.some((area) => sore.has(area)))
        const chosen: LibraryEntry[] = []
        for (const slot of SLOTS) {
            if (chosen.length >= this.options.maxExercises) break
            const pick = eligible
                .filter(
                    (e) =>
                        !chosen.includes(e) &&
                        (slot.keys
                            ? slot.keys.includes(e.key)
                            : e.primary.some((m) => slot.muscles.includes(m)))
                )
                .toSorted(
                    (a, b) =>
                        usesOwned(b) - usesOwned(a) ||
                        rank(b) - rank(a) ||
                        a.level - b.level ||
                        a.key.localeCompare(b.key)
                )[0]
            if (pick) chosen.push(pick)
        }
        return chosen
    }

    /** Available days of the week starting `weekStart`, on or after `from`, with their offsets. */
    private daysFrom(
        profile: UserProfile,
        weekStart: LocalDate,
        from: LocalDate
    ): { day: Weekday; offset: number }[] {
        const available = new Set(profile.availableDays)
        return Array.from({ length: 7 }, (_, offset) => ({
            date: weekStart.addDays(offset),
            offset,
        }))
            .filter(
                ({ date }) =>
                    !date.isBefore(from) && available.has(date.weekday())
            )
            .map(({ date, offset }) => ({ day: date.weekday(), offset }))
    }

    /**
     * Days of a partial first week: the first one (today, when available) and then, in
     * calendar order, every next one that leaves a rest day in between, up to `maxDays`.
     */
    private spacedDays(
        days: readonly { day: Weekday; offset: number }[]
    ): Weekday[] {
        const out: Weekday[] = []
        let last = Number.NEGATIVE_INFINITY
        for (const { day, offset } of days) {
            if (out.length >= this.options.maxDays) break
            if (offset - last < 2) continue
            out.push(day)
            last = offset
        }
        return out
    }

    /** Spreads training days as evenly as the available days allow. */
    trainingDays(available: readonly Weekday[]): Weekday[] {
        const days = Weekdays.normalize(available)
        const count = Math.min(this.options.maxDays, days.length)
        if (count >= days.length) return days
        let best: Weekday[] = days.slice(0, count)
        let bestGap = -1
        for (const combo of combinations(days, count)) {
            const idx = combo.map((d) => Weekdays.index(d))
            const gaps = idx.map(
                (v, i) =>
                    ((idx[(i + 1) % idx.length] as number) - v + 7) % 7 || 7
            )
            const minGap = Math.min(...gaps)
            if (minGap > bestGap) {
                bestGap = minGap
                best = combo
            }
        }
        return best
    }

    private sets(entry: LibraryEntry, profile: UserProfile): number {
        return profile.goal === 'rehab'
            ? Math.max(1, entry.dose.sets - 1)
            : entry.dose.sets
    }

    private goalLabel(profile: UserProfile): string {
        return { rehab: '재활', fitness: '체력', strength: '근력' }[
            profile.goal
        ]
    }
}

/** Prefers what the user said they own: a step box means step-ups (M10). */
function usesOwned(entry: LibraryEntry): number {
    return entry.equipment.length > 0 ? 1 : 0
}

/** Prefers camera-countable exercises (zero-touch workouts). */
function rank(entry: LibraryEntry): number {
    return entry.starter ? 1 : 0
}

function* combinations<T>(
    items: readonly T[],
    k: number,
    start = 0,
    prefix: T[] = []
): Generator<T[]> {
    if (prefix.length === k) {
        yield prefix
        return
    }
    for (let i = start; i < items.length; i++)
        yield* combinations(items, k, i + 1, [...prefix, items[i] as T])
}
