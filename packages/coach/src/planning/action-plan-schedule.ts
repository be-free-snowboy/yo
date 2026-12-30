import {
    Weekdays,
    type ActionPlan,
    type LocalDate,
    type TimeOfDay,
} from '@yo/domain'

export interface Reminder {
    readonly plan: ActionPlan
    readonly date: LocalDate
    readonly time: TimeOfDay
    /** "평일 저녁 식사 후, 거실에서" style message. */
    readonly message: string
}

/**
 * Upcoming implementation-intention reminders (spec "실행 계획"): every enabled plan's
 * next local occurrences within the horizon, strictly after `from`. Local date + time
 * only; the platform adapter converts them to instants with the user's time zone (so
 * daylight-saving changes are handled where the zone is known).
 */
export class ActionPlanSchedule {
    upcoming(
        plans: readonly ActionPlan[],
        from: { date: LocalDate; minutes: number },
        horizonDays = 7
    ): Reminder[] {
        const out: Reminder[] = []
        for (const plan of plans) {
            if (!plan.enabled) continue
            for (let offset = 0; offset <= horizonDays; offset++) {
                const date = from.date.addDays(offset)
                if (date.weekday() !== plan.weekday) continue
                if (offset === 0 && plan.time.minutesOfDay() <= from.minutes)
                    continue
                out.push({
                    plan,
                    date,
                    time: plan.time,
                    message: message(plan),
                })
            }
        }
        return out.toSorted(
            (a, b) =>
                a.date.compare(b.date) ||
                a.time.minutesOfDay() - b.time.minutesOfDay()
        )
    }
}

function message(plan: ActionPlan): string {
    const where = plan.place ? `${plan.place}에서 ` : ''
    return `${where}운동할 시간이에요. 5분만 해도 좋아요.`
}

export const weekdayLabel = (day: ActionPlan['weekday']): string =>
    ['월', '화', '수', '목', '금', '토', '일'][Weekdays.index(day)] as string
