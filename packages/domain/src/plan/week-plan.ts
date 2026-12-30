import { Result } from '../shared/result'
import { ValidationError } from '../shared/errors'
import type { PlanId, SetPieceId } from '../shared/ids'
import { LocalDate } from '../shared/local-date'
import { WEEKDAYS, Weekdays, type Weekday } from '../shared/weekday'

export type WeekPlanStatus = 'proposed' | 'active' | 'archived'
export type WeekDays = Readonly<Record<Weekday, readonly SetPieceId[]>>

export interface WeekPlanProps {
    readonly id: PlanId
    readonly weekStart: LocalDate
    readonly days: WeekDays
    readonly status: WeekPlanStatus
    readonly rationale?: string
}

export function emptyWeekDays(): Record<Weekday, SetPieceId[]> {
    return { mon: [], tue: [], wed: [], thu: [], fri: [], sat: [], sun: [] }
}

/**
 * Which goals are trained on which weekday for one week. Lifecycle:
 * `proposed` (weekly review / AI) → `active` (accepted) → `archived` (week over or
 * replaced). Only the user's acceptance activates a plan.
 */
export class WeekPlan implements WeekPlanProps {
    declare readonly id: PlanId
    declare readonly weekStart: LocalDate
    declare readonly days: WeekDays
    declare readonly status: WeekPlanStatus
    declare readonly rationale?: string

    private constructor(props: WeekPlanProps) {
        Object.assign(this, props)
        Object.freeze(this)
    }

    static create(props: WeekPlanProps): Result<WeekPlan, ValidationError> {
        if (!['proposed', 'active', 'archived'].includes(props.status)) {
            return Result.err(
                new ValidationError(
                    'plan.status',
                    `Unknown plan status "${props.status}"`
                )
            )
        }
        const days: Record<Weekday, readonly SetPieceId[]> = emptyWeekDays()
        for (const day of WEEKDAYS) {
            const ids = props.days[day] ?? []
            if (new Set(ids).size !== ids.length) {
                return Result.err(
                    new ValidationError(
                        'plan.duplicate',
                        `Duplicate set piece on ${day}`
                    )
                )
            }
            days[day] = Object.freeze([...ids])
        }
        return Result.ok(new WeekPlan({ ...props, days: Object.freeze(days) }))
    }

    get weekEnd(): LocalDate {
        return this.weekStart.addDays(6)
    }

    contains(date: LocalDate): boolean {
        return date.isWithin(this.weekStart, this.weekEnd)
    }

    setPiecesOn(day: Weekday): readonly SetPieceId[] {
        return this.days[day]
    }

    setPiecesOnDate(date: LocalDate): readonly SetPieceId[] {
        return this.contains(date) ? this.days[date.weekday()] : []
    }

    /** Weekdays with at least one planned goal, in ISO order. */
    plannedDays(): Weekday[] {
        return WEEKDAYS.filter((d) => this.days[d].length > 0)
    }

    plannedDates(): LocalDate[] {
        const offsetOf = (d: Weekday) =>
            (Weekdays.index(d) - Weekdays.index(this.weekStart.weekday()) + 7) %
            7
        return this.plannedDays()
            .map((d) => this.weekStart.addDays(offsetOf(d)))
            .toSorted((a, b) => a.compare(b))
    }

    allSetPieceIds(): SetPieceId[] {
        return [...new Set(WEEKDAYS.flatMap((d) => this.days[d]))]
    }

    activate(): Result<WeekPlan, ValidationError> {
        if (this.status !== 'proposed') {
            return Result.err(
                new ValidationError(
                    'plan.transition',
                    `Cannot activate a ${this.status} plan`
                )
            )
        }
        return Result.ok(this.with({ status: 'active' }))
    }

    archive(): WeekPlan {
        return this.status === 'archived'
            ? this
            : this.with({ status: 'archived' })
    }

    /** Replaces the goals for one day (proposed plans only). */
    withDay(
        day: Weekday,
        ids: readonly SetPieceId[]
    ): Result<WeekPlan, ValidationError> {
        if (this.status !== 'proposed') {
            return Result.err(
                new ValidationError(
                    'plan.immutable',
                    'Only proposed plans can be edited'
                )
            )
        }
        return WeekPlan.create({
            ...this.toProps(),
            days: { ...this.days, [day]: ids },
        })
    }

    /** Move a whole workout, or the goals for one exercise, within an active plan. */
    moveWorkout(
        from: LocalDate,
        to: LocalDate,
        exerciseGoals?: ReadonlySet<SetPieceId>
    ): Result<WeekPlan, ValidationError> {
        const source = this.setPiecesOnDate(from)
        const target = this.setPiecesOnDate(to)
        const pieces = exerciseGoals
            ? source.filter((id) => exerciseGoals.has(id))
            : source
        const occupied = exerciseGoals
            ? target.some((id) => exerciseGoals.has(id))
            : target.length > 0
        if (
            this.status !== 'active' ||
            pieces.length === 0 ||
            !this.contains(to) ||
            occupied
        ) {
            return Result.err(
                new ValidationError(
                    'plan.move_unavailable',
                    'These dates cannot be used for the workout move'
                )
            )
        }
        return WeekPlan.create({
            ...this.toProps(),
            days: {
                ...this.days,
                [from.weekday()]: source.filter((id) => !pieces.includes(id)),
                [to.weekday()]: [...target, ...pieces],
            },
        })
    }

    /** Swaps one goal for another everywhere (e.g. an accepted revision). */
    replaceSetPiece(from: SetPieceId, to: SetPieceId): WeekPlan {
        const days = emptyWeekDays()
        for (const d of WEEKDAYS) {
            const mapped = this.days[d].map((id) => (id === from ? to : id))
            // A day already holding `to` keeps it once (trial #2, m9).
            days[d] = [...new Set(mapped)]
        }
        return WeekPlan.create({ ...this.toProps(), days }).unwrap()
    }

    toProps(): WeekPlanProps {
        return {
            id: this.id,
            weekStart: this.weekStart,
            days: this.days,
            status: this.status,
            ...(this.rationale !== undefined
                ? { rationale: this.rationale }
                : {}),
        }
    }

    private with(changes: Partial<WeekPlanProps>): WeekPlan {
        return new WeekPlan({ ...this.toProps(), ...changes })
    }
}
