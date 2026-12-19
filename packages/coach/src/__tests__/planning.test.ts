import { describe, expect, it } from 'vitest'
import {
    ActionPlans,
    BODY_AREAS,
    LocalDate,
    SequentialIdGenerator,
    UserProfile,
    asId,
} from '@yo/domain'
import { ActionPlanSchedule, FirstWeekPlanner, weekdayLabel } from '../index'

const monday = LocalDate.of('2026-12-14')
const profile = (
    input: Partial<Parameters<typeof UserProfile.create>[0]> = {}
) =>
    UserProfile.create({
        goal: 'fitness',
        availableDays: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'],
        equipment: ['mat', 'stepBox', 'chair', 'wall'],
        timeZone: 'Asia/Seoul',
        ...input,
    }).unwrap()

describe('FirstWeekPlanner', () => {
    const planner = new FirstWeekPlanner()

    it('builds a balanced, proposed first week with starter templates for camera counting', () => {
        const week = planner
            .plan(profile(), monday, new SequentialIdGenerator())
            .unwrap()
        expect(week.plan.status).toBe('proposed')
        expect(week.setPieces.length).toBeGreaterThanOrEqual(4)
        expect(week.setPieces.length).toBeLessThanOrEqual(5)
        expect(
            week.setPieces.every(
                (p) => p.source === 'rule' && p.validFrom.equals(monday)
            )
        ).toBe(true)
        // Every reps goal has a motion template (invariant 3).
        for (const piece of week.setPieces) {
            const exercise = week.exercises.find(
                (e) => e.id === piece.exerciseId
            )
            expect(exercise && piece.isCompatibleWith(exercise)).toBe(true)
            const hasTemplate = week.templates.some(
                (t) => t.id === exercise?.motionTemplateId
            )
            expect(piece.target.type !== 'reps' || hasTemplate).toBe(true)
        }
        expect(week.templates.length).toBeGreaterThan(0)
        const days = Object.entries(week.plan.days)
            .filter(([, items]) => items.length > 0)
            .map(([d]) => d)
        expect(days).toHaveLength(3)
        expect(week.plan.rationale).toContain('주 3일')
    })

    it('never loads a sore area and respects equipment (P3)', () => {
        const sore = profile({ soreAreas: ['knee'] })
        const week = planner
            .plan(sore, monday, new SequentialIdGenerator())
            .unwrap()
        expect(
            week.exercises.some((e) => e.isContraindicatedFor(['knee']))
        ).toBe(false)
        const bare = planner.select(profile({ equipment: [] }))
        expect(bare.every((e) => e.equipment.length === 0)).toBe(true)
    })

    it('keeps rehab gentle and fails clearly when nothing is safe', () => {
        const rehab = planner.select(
            profile({ goal: 'rehab', medicalNoticeAcceptedAt: 1 })
        )
        expect(rehab.every((e) => e.level <= 1)).toBe(true)
        const everything = profile({
            soreAreas: [...BODY_AREAS],
            equipment: [],
        })
        expect(
            planner.select(everything).every((e) => e.loads.length === 0)
        ).toBe(true)
        const nothing = new FirstWeekPlanner(undefined, {
            maxExercises: 0,
        }).plan(profile(), monday, new SequentialIdGenerator())
        expect(!nothing.ok && nothing.error.code).toBe('planner.no_exercises')
    })

    it('spreads training days as evenly as availability allows', () => {
        expect(
            planner.trainingDays([
                'mon',
                'tue',
                'wed',
                'thu',
                'fri',
                'sat',
                'sun',
            ])
        ).toEqual(['mon', 'wed', 'fri'])
        expect(planner.trainingDays(['sat', 'mon'])).toEqual(['mon', 'sat'])
        // Never two back-to-back days when a rest day can be kept between sessions.
        expect(planner.trainingDays(['mon', 'tue', 'thu', 'sat'])).toEqual([
            'mon',
            'thu',
            'sat',
        ])
        expect(planner.trainingDays(['wed'])).toEqual(['wed'])
    })
})

describe('ActionPlanSchedule', () => {
    const plan = (
        id: string,
        weekday: string,
        time: string,
        place = '거실',
        enabled = true
    ) =>
        ActionPlans.create({
            id: asId(id),
            weekday,
            time,
            place,
            enabled,
        }).unwrap()

    it('lists the next local occurrences after now, in order, skipping disabled plans', () => {
        const plans = [
            plan('a', 'mon', '19:30'),
            plan('b', 'wed', '07:00', ''),
            plan('c', 'tue', '08:00', '방', false),
        ]
        const upcoming = new ActionPlanSchedule().upcoming(
            plans,
            { date: monday, minutes: 20 * 60 },
            7
        )
        expect(
            upcoming.map((r) => `${r.date.toString()} ${r.plan.id}`)
        ).toEqual(['2026-12-16 b', '2026-12-21 a'])
        expect(upcoming[1]?.message).toBe(
            '거실에서 운동할 시간이에요. 5분만 해도 좋아요.'
        )
        expect(upcoming[0]?.message).toBe(
            '운동할 시간이에요. 5분만 해도 좋아요.'
        )
        const early = new ActionPlanSchedule().upcoming(
            plans,
            { date: monday, minutes: 60 },
            7
        )
        expect(early[0]?.date.toString()).toBe('2026-12-14')
        expect(weekdayLabel('sun')).toBe('일')
    })
})
