import { Result, Weekdays, type Weekday } from '@yo/domain'
import type { Repositories, UnitOfWork } from '../ports/repositories'
import { AppErrors } from '../shared/errors'
import { transact } from '../shared/transaction'
import type { Outcome, UseCase } from '../shared/use-case'

export interface Preferences {
    /** Voice cues during workouts ("음성 켜기/끄기"). */
    readonly voiceEnabled: boolean
    /** First day of the week for plans, rings and the calendar. */
    readonly weekStartsOn: Weekday
}

export class GetPreferences implements UseCase<void, Preferences> {
    constructor(
        private readonly deps: { readonly repos: Pick<Repositories, 'profile'> }
    ) {}

    async execute(): Outcome<Preferences> {
        const profile = await this.deps.repos.profile.get()
        if (!profile) return Result.err(AppErrors.notOnboarded())
        return Result.ok({
            voiceEnabled: profile.voiceEnabled,
            weekStartsOn: profile.weekStartsOn,
        })
    }
}

/**
 * Settings: voice on/off and the week start. A new week start applies to plans made
 * from now on (reviews and restarts); stored plans keep their own week.
 */
export class UpdatePreferences implements UseCase<
    { readonly voiceEnabled?: boolean; readonly weekStartsOn?: string },
    Preferences
> {
    constructor(private readonly deps: { readonly uow: UnitOfWork }) {}

    execute(input: {
        readonly voiceEnabled?: boolean
        readonly weekStartsOn?: string
    }): Outcome<Preferences> {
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
            })
            if (!updated.ok) return Result.err(updated.error)
            await repos.profile.save(updated.value)
            return Result.ok({
                voiceEnabled: updated.value.voiceEnabled,
                weekStartsOn: updated.value.weekStartsOn,
            })
        })
    }
}
