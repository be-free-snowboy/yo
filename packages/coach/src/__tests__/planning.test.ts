import { describe, expect, it } from 'vitest'
import {
    ActionPlans,
    BODY_AREAS,
    ExerciseLibrary,
    LocalDate,
    SequentialIdGenerator,
    UserProfile,
    asId,
} from '@yo/domain'
import {
    ActionPlanSchedule,
    FirstWeekPlanner,
    WeeklyReviewComposer,
    weekdayLabel,
} from '../index'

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

describe('FirstWeekPlanner — onboarding day and equipment (trial #2, M9, M10)', () => {
    const planner = new FirstWeekPlanner()

    it('starts on the onboarding day and leaves earlier days empty, so the first review is fair', () => {
        const friday = LocalDate.of('2026-12-18')
        const week = planner
            .plan(
                profile({ availableDays: ['mon', 'wed', 'fri', 'sat', 'sun'] }),
                friday,
                new SequentialIdGenerator()
            )
            .unwrap()
        expect(week.plan.weekStart.toString()).toBe('2026-12-14')
        expect(week.plan.plannedDays()).toEqual(['fri', 'sun'])
        expect(week.plan.rationale).toContain('주 2일')
        // Full first session on Friday → adherence 1/2 after Friday, never "주 3일 대신 1일".
        const review = new WeeklyReviewComposer().adherence(week.plan, [])
        expect(review.plannedDays).toBe(2)
    })

    it('moves to next week when no available day is left, and honours a Sunday week start', () => {
        const saturday = LocalDate.of('2026-12-19')
        const week = planner
            .plan(
                profile({ availableDays: ['mon', 'wed'] }),
                saturday,
                new SequentialIdGenerator()
            )
            .unwrap()
        expect(week.plan.weekStart.toString()).toBe('2026-12-21')
        expect(week.plan.plannedDays()).toEqual(['mon', 'wed'])
        const sunStart = planner
            .plan(
                profile({
                    availableDays: ['sun', 'tue', 'thu'],
                    weekStartsOn: 'sun',
                }),
                LocalDate.of('2026-12-15'),
                new SequentialIdGenerator()
            )
            .unwrap()
        expect(sunStart.plan.weekStart.toString()).toBe('2026-12-13')
        expect(sunStart.plan.plannedDays()).toEqual(['tue', 'thu'])
    })

    it('uses the equipment the user owns: a step box owner gets step-ups', () => {
        for (const goal of ['rehab', 'fitness'] as const) {
            const p = profile({
                goal,
                equipment: ['stepBox', 'mat', 'chair', 'wall'],
                ...(goal === 'rehab' ? { medicalNoticeAcceptedAt: 1 } : {}),
            })
            const keys = planner.select(p).map((e) => e.key)
            expect(keys, goal).toContain('step-up')
            for (const item of p.equipment) {
                const possible = new ExerciseLibrary()
                    .all()
                    .some(
                        (e) =>
                            e.equipment.includes(item) &&
                            e.goals.includes(goal) &&
                            e.level <= (goal === 'rehab' ? 1 : 2)
                    )
                if (possible)
                    expect(
                        planner
                            .select(p)
                            .some((e) => e.equipment.includes(item)),
                        `${goal} ${item}`
                    ).toBe(true)
            }
        }
        expect(
            planner.select(profile({ equipment: [] })).map((e) => e.key)
        ).toContain('march')
    })
})
