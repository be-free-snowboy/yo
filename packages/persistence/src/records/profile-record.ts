import { Result, UserProfile, WEEKDAYS, type ValidationError } from '@yo/domain'
import { D, type Infer } from '../codec/decoder'
import { present } from './ids'

export const PROFILE_DATA = D.object({
    goal: D.string(),
    availableDays: D.array(D.string()),
    equipment: D.array(D.string()),
    soreAreas: D.array(D.string()),
    weekStartsOn: D.oneOf(WEEKDAYS),
    locale: D.string(),
    timeZone: D.string(),
    voiceEnabled: D.boolean(),
    medicalNoticeAcceptedAt: D.integer().optional(),
})

/** Plain, JSON-safe form of the `UserProfile`. */
export type ProfileData = Infer<typeof PROFILE_DATA>

/** `UserProfile` ⇄ `ProfileData`; rehydration goes through `UserProfile.create`. */
export class ProfileCodec {
    toData(profile: UserProfile): ProfileData {
        return {
            goal: profile.goal,
            availableDays: [...profile.availableDays],
            equipment: [...profile.equipment],
            soreAreas: [...profile.soreAreas],
            weekStartsOn: profile.weekStartsOn,
            locale: profile.locale,
            timeZone: profile.timeZone,
            voiceEnabled: profile.voiceEnabled,
            ...present(
                'medicalNoticeAcceptedAt',
                profile.medicalNoticeAcceptedAt
            ),
        }
    }

    toDomain(data: ProfileData): Result<UserProfile, ValidationError> {
        return UserProfile.create(data)
    }
}
