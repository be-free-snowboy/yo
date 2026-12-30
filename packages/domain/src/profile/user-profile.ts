import { Result } from '../shared/result'
import { ValidationError } from '../shared/errors'
import { Weekdays, type Weekday } from '../shared/weekday'
import {
    isBodyArea,
    isEquipment,
    type BodyArea,
    type Equipment,
} from '../catalog/equipment'

export type TrainingGoal = 'rehab' | 'fitness' | 'strength'

export interface UserProfileProps {
    readonly goal: TrainingGoal
    readonly availableDays: readonly Weekday[]
    readonly equipment: readonly Equipment[]
    readonly soreAreas: readonly BodyArea[]
    readonly weekStartsOn: Weekday
    /** BCP 47, e.g. "ko-KR". */
    readonly locale: string
    /** IANA zone, e.g. "Asia/Seoul". */
    readonly timeZone: string
    readonly voiceEnabled: boolean
    /** When the "not medical advice" notice was acknowledged (rehab safety). */
    readonly medicalNoticeAcceptedAt?: number
}

/** The answers from first launch, editable in settings. */
export class UserProfile implements UserProfileProps {
    declare readonly goal: TrainingGoal
    declare readonly availableDays: readonly Weekday[]
    declare readonly equipment: readonly Equipment[]
    declare readonly soreAreas: readonly BodyArea[]
    declare readonly weekStartsOn: Weekday
    declare readonly locale: string
    declare readonly timeZone: string
    declare readonly voiceEnabled: boolean
    declare readonly medicalNoticeAcceptedAt?: number

    private constructor(props: UserProfileProps) {
        Object.assign(this, props)
        Object.freeze(this)
    }

    static create(input: {
        goal: string
        availableDays: readonly string[]
        equipment?: readonly string[]
        soreAreas?: readonly string[]
        weekStartsOn?: string
        locale?: string
        timeZone: string
        voiceEnabled?: boolean
        medicalNoticeAcceptedAt?: number
    }): Result<UserProfile, ValidationError> {
        if (!['rehab', 'fitness', 'strength'].includes(input.goal)) {
            return Result.err(
                new ValidationError(
                    'profile.goal',
                    `Unknown goal "${input.goal}"`
                )
            )
        }
        const days: Weekday[] = []
        for (const raw of input.availableDays) {
            const day = Weekdays.parse(raw)
            if (!day.ok) return Result.err(day.error)
            days.push(day.value)
        }
        if (days.length === 0) {
            return Result.err(
                new ValidationError(
                    'profile.days',
                    'Pick at least one available day'
                )
            )
        }
        const equipment = input.equipment ?? []
        if (!equipment.every(isEquipment))
            return Result.err(
                new ValidationError('profile.equipment', 'Unknown equipment')
            )
        const sore = input.soreAreas ?? []
        if (!sore.every(isBodyArea))
            return Result.err(
                new ValidationError('profile.sore', 'Unknown body area')
            )
        if (
            !/^[A-Za-z]+(?:[_+-][A-Za-z0-9]+)*(?:\/[A-Za-z0-9_+-]+)*$/.test(
                input.timeZone
            )
        ) {
            return Result.err(
                new ValidationError(
                    'profile.time_zone',
                    `Invalid time zone "${input.timeZone}"`
                )
            )
        }
        const weekStartsOn = Weekdays.parse(input.weekStartsOn ?? 'mon')
        if (!weekStartsOn.ok) return Result.err(weekStartsOn.error)
        if (
            input.goal === 'rehab' &&
            input.medicalNoticeAcceptedAt === undefined
        ) {
            return Result.err(
                new ValidationError(
                    'profile.medical_notice',
                    'Rehabilitation use requires acknowledging that Yo is not medical advice'
                )
            )
        }
        return Result.ok(
            new UserProfile({
                goal: input.goal as TrainingGoal,
                availableDays: Object.freeze(Weekdays.normalize(days)),
                equipment: Object.freeze([
                    ...new Set(equipment),
                ] as Equipment[]),
                soreAreas: Object.freeze([...new Set(sore)] as BodyArea[]),
                weekStartsOn: weekStartsOn.value,
                locale: input.locale ?? 'ko-KR',
                timeZone: input.timeZone,
                voiceEnabled: input.voiceEnabled ?? true,
                ...(input.medicalNoticeAcceptedAt !== undefined
                    ? { medicalNoticeAcceptedAt: input.medicalNoticeAcceptedAt }
                    : {}),
            })
        )
    }

    isAvailableOn(day: Weekday): boolean {
        return this.availableDays.includes(day)
    }

    update(
        changes: Partial<UserProfileProps>
    ): Result<UserProfile, ValidationError> {
        const next = { ...this.toProps(), ...changes }
        return UserProfile.create({
            ...next,
            availableDays: next.availableDays,
            equipment: next.equipment,
            soreAreas: next.soreAreas,
        })
    }

    toProps(): UserProfileProps {
        return { ...this }
    }
}
