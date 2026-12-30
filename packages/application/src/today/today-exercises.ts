import {
    Result,
    type Clock,
    type ExerciseId,
    type GoalHistory,
    type LocalDate,
    type SetPieceId,
} from '@yo/domain'
import type { SettingsStore, UnitOfWork } from '../ports/repositories'
import { ApplicationError } from '../shared/errors'
import { SettingKeys } from '../shared/setting-keys'
import { transact } from '../shared/transaction'
import type { Outcome } from '../shared/use-case'

export interface SetTodayExerciseInput {
    readonly date: LocalDate
    readonly exerciseId: ExerciseId
    readonly selected: boolean
}

export function goalForToday(history: GoalHistory, date: LocalDate) {
    // The first goal can start tomorrow when onboarding schedules the first plan then.
    return history.currentAt(date) ?? history.all()[0]
}

export async function readTodayExercises(
    settings: SettingsStore,
    date: LocalDate
): Promise<SetPieceId[]> {
    const raw = await settings.get(SettingKeys.todayExercises)
    if (!raw) return []
    try {
        const saved = JSON.parse(raw) as {
            date?: unknown
            goals?: unknown
        } | null
        return saved?.date === date.toString() && Array.isArray(saved.goals)
            ? saved.goals.filter(
                  (id): id is SetPieceId => typeof id === 'string'
              )
            : []
    } catch {
        return []
    }
}

function unavailable() {
    return new ApplicationError(
        'plan.today_unavailable',
        'Today’s workout selection can no longer be edited'
    )
}

/** Set a one-day addition without moving or extending a confirmed week. */
export function setTodayExercise(
    deps: { readonly uow: UnitOfWork; readonly clock: Clock },
    input: SetTodayExerciseInput
): Outcome<void> {
    return transact<void>(deps.uow, async (repos) => {
        const date = deps.clock.today()
        if (!input.date.equals(date)) return Result.err(unavailable())
        const [sessions, exercises, history, saved] = await Promise.all([
            repos.sessions.between(date, date),
            repos.exercises.list(),
            repos.setPieces.historyFor(input.exerciseId),
            readTodayExercises(repos.settings, date),
        ])
        const exercise = exercises.find(
            (entry) => entry.id === input.exerciseId
        )
        if (!exercise || sessions.length > 0) return Result.err(unavailable())

        const ids = new Set(history.all().map((goal) => goal.id))
        const goals = saved.filter((id) => !ids.has(id))
        if (input.selected) {
            const goal = goalForToday(history, date)
            if (!goal?.isCompatibleWith(exercise))
                return Result.err(unavailable())
            goals.push(goal.id)
        }
        await repos.settings.set(
            SettingKeys.todayExercises,
            JSON.stringify({ date: date.toString(), goals })
        )
        return Result.ok(undefined)
    })
}
