import { FirstWeekPlanner } from '@yo/coach'
import {
    Result,
    UserProfile,
    type Clock,
    type IdGenerator,
    type WeekPlan,
} from '@yo/domain'
import type { UnitOfWork } from '../ports/repositories'
import { SettingKeys } from '../shared/setting-keys'
import { ApplicationError } from '../shared/errors'
import { transact } from '../shared/transaction'
import type { Outcome, UseCase } from '../shared/use-case'

/** The answers of "처음 시작". */
export interface OnboardingAnswers {
    readonly goal: string
    readonly availableDays: readonly string[]
    readonly equipment?: readonly string[]
    readonly soreAreas?: readonly string[]
    readonly weekStartsOn?: string
    readonly locale?: string
    /** IANA zone of the device, e.g. "Asia/Seoul". */
    readonly timeZone: string
    readonly voiceEnabled?: boolean
    /**
     * The user acknowledged that Yo is not medical advice. Required for rehabilitation
     * (P3); recorded with the time of acceptance.
     */
    readonly medicalNoticeAccepted?: boolean
}

export interface OnboardingResult {
    readonly profile: UserProfile
    /** The first week, already active: the first workout can be today. */
    readonly plan: WeekPlan
    readonly exerciseCount: number
}

/**
 * First launch (spec "처음 시작"): goal, available days, equipment and sore areas →
 * profile, the first week from today's local date (FirstWeekPlanner), its exercises,
 * starter motion templates and goals — all saved in one transaction and the plan
 * activated, so the user can start right away (P1).
 */
export class CompleteOnboarding implements UseCase<
    OnboardingAnswers,
    OnboardingResult
> {
    constructor(
        private readonly deps: {
            readonly uow: UnitOfWork
            readonly clock: Clock
            readonly ids: IdGenerator
            readonly planner?: FirstWeekPlanner
        }
    ) {}

    execute(answers: OnboardingAnswers): Outcome<OnboardingResult> {
        const { uow, clock, ids } = this.deps
        const planner = this.deps.planner ?? new FirstWeekPlanner()
        return transact<OnboardingResult>(uow, async (repos) => {
            if (await repos.profile.get())
                return Result.err(
                    new ApplicationError(
                        'onboarding.already_done',
                        'A profile already exists; change it in settings'
                    )
                )
            if (
                answers.goal === 'rehab' &&
                answers.medicalNoticeAccepted !== true
            )
                return Result.err(
                    new ApplicationError(
                        'onboarding.medical_notice_required',
                        'Rehabilitation use requires accepting the "not medical advice" notice'
                    )
                )
            const now = clock.now()
            const profile = UserProfile.create({
                ...answers,
                ...(answers.medicalNoticeAccepted
                    ? { medicalNoticeAcceptedAt: now }
                    : {}),
            })
            if (!profile.ok) return Result.err(profile.error)
            const week = planner.plan(profile.value, clock.today(), ids)
            if (!week.ok) return Result.err(week.error)
            const plan = week.value.plan.activate()
            if (!plan.ok) return Result.err(plan.error)

            await repos.profile.save(profile.value)
            // Exercise ↔ template references are checked at commit (deferred keys).
            for (const exercise of week.value.exercises)
                await repos.exercises.save(exercise)
            for (const template of week.value.templates)
                await repos.templates.save(template)
            for (const piece of week.value.setPieces)
                await repos.setPieces.save(piece)
            await repos.plans.save(plan.value)
            await repos.settings.set(
                SettingKeys.scheduleStartedOn,
                clock.today().toString()
            )
            return Result.ok({
                profile: profile.value,
                plan: plan.value,
                exerciseCount: week.value.exercises.length,
            })
        })
    }
}
