import {
    Result,
    Weekdays,
    type BodyArea,
    type Equipment,
    type UserProfile,
    type Weekday,
} from '@yo/domain'
import type { Repositories, UnitOfWork } from '../ports/repositories'
import { AppErrors } from '../shared/errors'
import { transact } from '../shared/transaction'
import type { Outcome, UseCase } from '../shared/use-case'

export interface Preferences {
    /** Voice cues during workouts ("음성 켜기/끄기"). */
    readonly voiceEnabled: boolean
    /** First day of the week for plans, rings and the calendar. */
    readonly weekStartsOn: Weekday
    /** Days the user can train; the next review lays the week on them (trial #4, H1). */
    readonly availableDays: readonly Weekday[]
    readonly equipment: readonly Equipment[]
    /** Areas that hurt: exercises loading them are left out of new plans. */
    readonly soreAreas: readonly BodyArea[]
}

export interface PreferenceChanges {
    readonly voiceEnabled?: boolean
    readonly weekStartsOn?: string
    readonly availableDays?: readonly Weekday[]
    readonly equipment?: readonly Equipment[]
    readonly soreAreas?: readonly BodyArea[]
}

function toPreferences(profile: UserProfile): Preferences {
    return {
        voiceEnabled: profile.voiceEnabled,
        weekStartsOn: profile.weekStartsOn,
        availableDays: profile.availableDays,
        equipment: profile.equipment,
        soreAreas: profile.soreAreas,
    }
}

export class GetPreferences implements UseCase<void, Preferences> {
    constructor(
        private readonly deps: { readonly repos: Pick<Repositories, 'profile'> }
    ) {}

    async execute(): Outcome<Preferences> {
        const profile = await this.deps.repos.profile.get()
        if (!profile) return Result.err(AppErrors.notOnboarded())
        return Result.ok(toPreferences(profile))
    }
}

/**
 * Settings: voice on/off, the week start, available days, equipment and sore areas.
 * They apply to plans made from now on (the next review re-lays the week on new
 * available days; restarts use the equipment and sore areas); stored plans keep theirs.
 */
export class UpdatePreferences implements UseCase<
    PreferenceChanges,
    Preferences
> {
    constructor(private readonly deps: { readonly uow: UnitOfWork }) {}

    execute(input: PreferenceChanges): Outcome<Preferences> {
        return transact<Preferences>(this.deps.uow, async (repos) => {
            const profile = await repos.profile.get()
            if (!profile) return Result.err(AppErrors.notOnboarded())
            let weekStartsOn = profile.weekStartsOn
            if (input.weekStartsOn !== undefined) {
                const day = Weekdays.parse(input.weekStartsOn)
                if (!day.ok) return Result.err(day.error)
                weekStartsOn = day.value
            }
            const updated = profile.update({
                weekStartsOn,
                ...(input.voiceEnabled !== undefined
                    ? { voiceEnabled: input.voiceEnabled }
                    : {}),
                ...(input.availableDays !== undefined
                    ? { availableDays: input.availableDays }
                    : {}),
                ...(input.equipment !== undefined
                    ? { equipment: input.equipment }
                    : {}),
                ...(input.soreAreas !== undefined
                    ? { soreAreas: input.soreAreas }
                    : {}),
            })
            if (!updated.ok) return Result.err(updated.error)
            await repos.profile.save(updated.value)
            return Result.ok(toPreferences(updated.value))
        })
    }
}
