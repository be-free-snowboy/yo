import { LocalDate, type ExerciseId } from '@yo/domain'
import type { SettingsStore } from '../ports/repositories'
import { SettingKeys } from './setting-keys'

/** Answers "was this exercise out of the plan that day?" for the rings. */
export type RetiredOn = (exerciseId: ExerciseId, date: LocalDate) => boolean

/**
 * The day each exercise was archived (trial #4, G1). Rings stop counting an archived
 * exercise's planned sets from that day on, so archiving mid-week never reads as missed
 * sets, while weeks before it keep the score they had.
 */
export const RetiredExercises = {
    async record(
        settings: SettingsStore,
        id: ExerciseId,
        on: LocalDate
    ): Promise<void> {
        const dates = await RetiredExercises.dates(settings)
        dates.set(id, on)
        await settings.set(
            SettingKeys.archivedOn,
            JSON.stringify(
                Object.fromEntries(
                    [...dates].map(([k, v]) => [k, v.toString()])
                )
            )
        )
    },

    async dates(settings: SettingsStore): Promise<Map<ExerciseId, LocalDate>> {
        const out = new Map<ExerciseId, LocalDate>()
        const raw = await settings.get(SettingKeys.archivedOn)
        if (raw === undefined) return out
        let value: unknown
        try {
            value = JSON.parse(raw)
        } catch {
            return out
        }
        if (typeof value !== 'object' || value === null) return out
        for (const [id, text] of Object.entries(value)) {
            if (typeof text !== 'string') continue
            const parsed = LocalDate.parse(text)
            if (parsed.ok) out.set(id as ExerciseId, parsed.value)
        }
        return out
    },

    /**
     * The predicate for `RingCalculator`. `active` is the set of exercises not archived;
     * an archived exercise with no recorded day (archived before the day was kept)
     * counts as retired on every day.
     */
    async predicate(
        settings: SettingsStore,
        active: ReadonlySet<ExerciseId>
    ): Promise<RetiredOn> {
        const dates = await RetiredExercises.dates(settings)
        return (id, date) => {
            if (active.has(id)) return false
            const on = dates.get(id)
            return on === undefined || !date.isBefore(on)
        }
    },
}

/** Left out of the rings when any of the lookups says so (archived, paused for pain). */
export function eitherOf(...lookups: readonly RetiredOn[]): RetiredOn {
    return (id, date) => lookups.some((retired) => retired(id, date))
}
