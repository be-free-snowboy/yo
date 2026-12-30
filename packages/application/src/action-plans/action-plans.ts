import { ActionPlanSchedule } from '@yo/coach'
import {
    ActionPlans,
    Result,
    type ActionPlan,
    type ActionPlanId,
    type Clock,
    type IdGenerator,
} from '@yo/domain'
import type { LocalTimeResolver } from '../ports/clock'
import type {
    LocalNotification,
    NotificationScheduler,
} from '../ports/notifications'
import type { Repositories, UnitOfWork } from '../ports/repositories'
import { AppErrors } from '../shared/errors'
import { localMinutesAt } from '../shared/local-time'
import { transact } from '../shared/transaction'
import type { Outcome, UseCase } from '../shared/use-case'

/** Every reminder id starts with this, so the set can be re-planned at once. */
export const ACTION_PLAN_ID_PREFIX = 'yo.action-plan'

/** Days of reminders kept scheduled ahead (re-planned on app start and every change). */
export const REMINDER_HORIZON_DAYS = 14

/**
 * Re-plans the action-plan reminders (spec "실행 계획", P1): every enabled plan's local
 * occurrences in the next two weeks, converted to instants in the profile's time zone by
 * the `LocalTimeResolver` (DST-safe), replacing whatever was scheduled before.
 */
export class ActionPlanReminders {
    private readonly schedule = new ActionPlanSchedule()

    constructor(
        private readonly deps: {
            readonly repos: Pick<Repositories, 'actionPlans' | 'profile'>
            readonly clock: Clock
            readonly time: LocalTimeResolver
            readonly notifications: NotificationScheduler
        }
    ) {}

    async reschedule(): Promise<readonly LocalNotification[]> {
        const { repos, clock, time, notifications } = this.deps
        await notifications.cancelByPrefix(ACTION_PLAN_ID_PREFIX)
        const profile = await repos.profile.get()
        if (!profile) return []
        const now = clock.now()
        const reminders = this.schedule.upcoming(
            await repos.actionPlans.list(),
            { date: clock.today(), minutes: localMinutesAt(clock, now) },
            REMINDER_HORIZON_DAYS
        )
        const planned = reminders
            .map((r) => ({
                id: `${ACTION_PLAN_ID_PREFIX}.${r.plan.id}.${r.date.toString()}`,
                at: time.instantOf(r.date, r.time, profile.timeZone),
                title: '운동할 시간이에요',
                body: r.message,
            }))
            .filter((n) => n.at > now)
        if (planned.length > 0) await notifications.schedule(planned)
        return planned
    }
}

/** Re-plans reminders on app start (and after a restore or a time-zone change). */
export class RescheduleReminders implements UseCase<
    void,
    readonly LocalNotification[]
> {
    constructor(private readonly reminders: ActionPlanReminders) {}

    async execute(): Outcome<readonly LocalNotification[]> {
        return Result.ok(await this.reminders.reschedule())
    }
}

export class ListActionPlans implements UseCase<void, readonly ActionPlan[]> {
    constructor(
        private readonly deps: {
            readonly repos: Pick<Repositories, 'actionPlans'>
        }
    ) {}

    async execute(): Outcome<readonly ActionPlan[]> {
        return Result.ok(await this.deps.repos.actionPlans.list())
    }
}

export interface ActionPlanInput {
    /** 'mon' … 'sun'. */
    readonly weekday: string
    /** "HH:mm", local. */
    readonly time: string
    /** "거실", "퇴근 후 회사 근처" … */
    readonly place: string
    readonly enabled?: boolean
}

/** "평일 저녁 식사 후, 거실에서": adds a plan and schedules its reminders. */
export class CreateActionPlan implements UseCase<ActionPlanInput, ActionPlan> {
    constructor(
        private readonly deps: {
            readonly uow: UnitOfWork
            readonly ids: IdGenerator
            readonly reminders: ActionPlanReminders
        }
    ) {}

    async execute(input: ActionPlanInput): Outcome<ActionPlan> {
        const plan = ActionPlans.create({
            id: this.deps.ids.next<'ActionPlan'>('ap'),
            ...input,
        })
        if (!plan.ok) return Result.err(plan.error)
        await this.deps.uow.run((repos) => repos.actionPlans.save(plan.value))
        await this.deps.reminders.reschedule()
        return Result.ok(plan.value)
    }
}

export class UpdateActionPlan implements UseCase<
    ActionPlanInput & { readonly id: ActionPlanId },
    ActionPlan
> {
    constructor(
        private readonly deps: {
            readonly uow: UnitOfWork
            readonly reminders: ActionPlanReminders
        }
    ) {}

    async execute(
        input: ActionPlanInput & { readonly id: ActionPlanId }
    ): Outcome<ActionPlan> {
        const saved = await transact<ActionPlan>(
            this.deps.uow,
            async (repos) => {
                const exists = (await repos.actionPlans.list()).some(
                    (p) => p.id === input.id
                )
                if (!exists)
                    return Result.err(
                        AppErrors.notFound('action_plan', input.id)
                    )
                const plan = ActionPlans.create(input)
                if (!plan.ok) return Result.err(plan.error)
                await repos.actionPlans.save(plan.value)
                return Result.ok(plan.value)
            }
        )
        if (saved.ok) await this.deps.reminders.reschedule()
        return saved
    }
}

export class DeleteActionPlan implements UseCase<
    { readonly id: ActionPlanId },
    ActionPlanId
> {
    constructor(
        private readonly deps: {
            readonly uow: UnitOfWork
            readonly reminders: ActionPlanReminders
        }
    ) {}

    async execute(input: { readonly id: ActionPlanId }): Outcome<ActionPlanId> {
        await this.deps.uow.run((repos) => repos.actionPlans.delete(input.id))
        await this.deps.reminders.reschedule()
        return Result.ok(input.id)
    }
}
