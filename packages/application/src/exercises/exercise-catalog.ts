import { planOn } from '@yo/coach'
import {
    Exercise,
    Result,
    SetPiece,
    type Clock,
    type IdGenerator,
    type LocalDate,
    type Modality,
    type PlanId,
    type SetPiece as Goal,
    type Weekday,
} from '@yo/domain'
import type { Repositories, UnitOfWork } from '../ports/repositories'
import { PendingExercises } from '../shared/pending-exercises'
import { transact } from '../shared/transaction'
import type { Outcome, UseCase } from '../shared/use-case'
import { goalForToday, readTodayExercises } from '../today/today-exercises'
import {
    confirmedWeeksOn,
    editableWorkoutDates,
} from '../today/workout-schedule'

export interface ExerciseSchedule {
    readonly planId: PlanId
    readonly weekStart: LocalDate
    readonly dates: readonly LocalDate[]
    readonly active: boolean
    readonly upcoming: boolean
    readonly editableDays: readonly Weekday[]
    readonly today?: { readonly date: LocalDate; readonly added: boolean }
}

export interface ExerciseSummary {
    readonly exercise: Exercise
    /** The goal in effect today (absent for an exercise without one). */
    readonly goal?: Goal
    readonly hasTemplate: boolean
    /** Its template is a library starter that still needs the 5-rep trial. */
    readonly needsTrial: boolean
    readonly schedule?: ExerciseSchedule
}

/** "운동 목록": icon grid with each exercise's current goal and template status. */
export class ListExercises implements UseCase<
    void,
    readonly ExerciseSummary[]
> {
    constructor(
        private readonly deps: {
            readonly repos: Pick<
                Repositories,
                | 'exercises'
                | 'setPieces'
                | 'templates'
                | 'plans'
                | 'sessions'
                | 'settings'
            >
            readonly clock: Clock
        }
    ) {}

    async execute(): Outcome<readonly ExerciseSummary[]> {
        const { repos, clock } = this.deps
        const today = clock.today()
        const [exercises, plans, additions] = await Promise.all([
            repos.exercises.list(),
            repos.plans.confirmedFrom(today),
            readTodayExercises(repos.settings, today),
        ])
        const { current, upcoming } = confirmedWeeksOn(plans, today)
        const confirmed = [current, upcoming].filter(
            (plan) => plan !== undefined
        )
        const lastActive =
            upcoming ?? (current?.status === 'active' ? current : undefined)
        const sessions = lastActive
            ? await repos.sessions.between(today, lastActive.weekEnd)
            : []
        const started = new Set(
            sessions.map((session) => session.date.toEpochDay())
        )
        const weeks = confirmed.map((plan) => ({
            plan,
            dates: plan
                .plannedDates()
                .filter((date) => planOn(plans, date)?.id === plan.id),
            editable: editableWorkoutDates(plan, plans, today, started),
        }))
        const out: ExerciseSummary[] = []
        for (const exercise of exercises) {
            const history = await repos.setPieces.historyFor(exercise.id)
            const goal = history.currentAt(today) ?? history.latest()
            const template = exercise.motionTemplateId
                ? await repos.templates.get(exercise.motionTemplateId)
                : undefined
            const goals = new Set(history.all().map((piece) => piece.id))
            const schedules = weeks.map(({ plan, dates, editable }) => {
                const isAssigned = (date: LocalDate) =>
                    plan.setPiecesOnDate(date).some((id) => goals.has(id))
                return {
                    planId: plan.id,
                    weekStart: plan.weekStart,
                    dates: dates.filter(isAssigned),
                    active: plan.status === 'active',
                    upcoming: plan.weekStart.isAfter(today),
                    editableDays: editable
                        .filter(
                            (date) =>
                                isAssigned(date) ||
                                history
                                    .currentAt(date)
                                    ?.isCompatibleWith(exercise)
                        )
                        .map((date) => date.weekday()),
                }
            })
            const schedule =
                schedules.find((entry) => entry.editableDays.length > 0) ??
                schedules.find((entry) => entry.dates.length > 0)
            const todayGoal = goalForToday(history, today)
            const todayOption =
                schedule?.upcoming &&
                !started.has(today.toEpochDay()) &&
                todayGoal?.isCompatibleWith(exercise)
                    ? {
                          date: today,
                          added: additions.some((id) => goals.has(id)),
                      }
                    : undefined
            out.push({
                exercise,
                ...(goal ? { goal } : {}),
                hasTemplate: template !== undefined,
                needsTrial: template?.isStarter() ?? false,
                ...(schedule
                    ? {
                          schedule: {
                              ...schedule,
                              ...(todayOption ? { today: todayOption } : {}),
                          },
                      }
                    : {}),
            })
        }
        return Result.ok(out)
    }
}

export interface NewExerciseInput {
    readonly name: string
    readonly icon: string
    readonly modality: Modality
    readonly muscles: readonly {
        readonly group: string
        readonly weight: number
    }[]
    readonly equipment?: readonly string[]
    /** A new exercise starts on the timer; a motion template can be recorded later. */
    readonly goal: {
        readonly sets: number
        readonly seconds: number
        readonly restSec: number
    }
}

/**
 * "운동 등록": + → name and icon → a timer exercise with its first (time) goal. Reps
 * goals need a motion template first (invariant 3), recorded with motion enrollment.
 */
export class CreateExercise implements UseCase<
    NewExerciseInput,
    { readonly exercise: Exercise; readonly goal: Goal }
> {
    constructor(
        private readonly deps: {
            readonly uow: UnitOfWork
            readonly clock: Clock
            readonly ids: IdGenerator
        }
    ) {}

    execute(
        input: NewExerciseInput
    ): Outcome<{ readonly exercise: Exercise; readonly goal: Goal }> {
        const { uow, clock, ids } = this.deps
        return transact(uow, async (repos) => {
            const exercise = Exercise.create({
                id: ids.next<'Exercise'>('ex'),
                name: input.name,
                icon: input.icon,
                kind: 'timer',
                modality: input.modality,
                muscles: input.muscles,
                ...(input.equipment ? { equipment: input.equipment } : {}),
            })
            if (!exercise.ok) return Result.err(exercise.error)
            const goal = SetPiece.forTime(
                ids.next<'SetPiece'>('sp'),
                exercise.value,
                input.goal.seconds,
                {
                    sets: input.goal.sets,
                    restSec: input.goal.restSec,
                    validFrom: clock.today(),
                    source: 'user',
                }
            )
            if (!goal.ok) return Result.err(goal.error)
            await repos.exercises.save(exercise.value)
            await repos.setPieces.save(goal.value)
            // It joins next week's plan at the next review (trial #4, E1).
            await PendingExercises.add(repos.settings, exercise.value.id)
            return Result.ok({ exercise: exercise.value, goal: goal.value })
        })
    }
}
