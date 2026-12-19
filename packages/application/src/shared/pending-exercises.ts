import type { ExerciseId } from '@yo/domain'
import type { SettingsStore } from '../ports/repositories'
import { SettingKeys } from './setting-keys'

/**
 * Exercises the user registered that no plan holds yet (trial #4, E1). The next weekly
 * review adds them to next week; deciding that review takes them off the list.
 */
export const PendingExercises = {
    async list(settings: SettingsStore): Promise<ExerciseId[]> {
        const raw = await settings.get(SettingKeys.pendingExercises)
        if (raw === undefined) return []
        try {
            const value: unknown = JSON.parse(raw)
            return Array.isArray(value)
                ? value.filter((v): v is ExerciseId => typeof v === 'string')
                : []
        } catch {
            return []
        }
    },

    async add(settings: SettingsStore, id: ExerciseId): Promise<void> {
        const ids = await PendingExercises.list(settings)
        if (!ids.includes(id))
            await settings.set(
                SettingKeys.pendingExercises,
                JSON.stringify([...ids, id])
            )
    },

    async remove(
        settings: SettingsStore,
        done: readonly ExerciseId[]
    ): Promise<void> {
        if (done.length === 0) return
        const left = (await PendingExercises.list(settings)).filter(
            (id) => !done.includes(id)
        )
        if (left.length === 0)
            await settings.delete(SettingKeys.pendingExercises)
        else
            await settings.set(
                SettingKeys.pendingExercises,
                JSON.stringify(left)
            )
    },
}
