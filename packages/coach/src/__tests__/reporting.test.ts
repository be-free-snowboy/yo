import { describe, expect, it } from 'vitest'
import {
    GoalHistory,
    LocalDate,
    SequentialIdGenerator,
    SetPiece,
    WeekPlan,
    asId,
    type SetPieceId,
} from '@yo/domain'
import {
    ExerciseTrendBuilder,
    MonthCalendarBuilder,
    MuscleBalance,
    PersonalRecords,
    RingCalculator,
    WeeklyFeedbackComposer,
    WeeklyReviewComposer,
    changePhrase,
    changeSentence,
    josa,
    planOn,
    weekdayHeaders,
} from '../index'
import { exercise, motion } from './fixtures'
import {
    histories,
    session,
    weekPlan,
    type DayLog,
} from './progression-fixtures'

const day = LocalDate.of
const stepGoal = SetPiece.forReps(asId('sp-step'), motion('step-up'), 10, {
    sets: 3,
    restSec: 45,
    validFrom: day('2026-11-30'),
    source: 'rule',
}).unwrap()
const plankGoal = SetPiece.forTime(asId('sp-plank'), exercise('plank'), 40, {
    sets: 2,
    restSec: 30,
    validFrom: day('2026-11-30'),
    source: 'rule',
}).unwrap()
const goals = new Map([
    ['step', stepGoal],
    ['plank', plankGoal],
])
const lookup = (id: SetPieceId) =>
    [stepGoal, plankGoal].find((g) => g.id === id)
const plan = weekPlan(
    'p1',
    '2026-12-07',
    [stepGoal.id, plankGoal.id],
    ['mon', 'wed', 'fri']
)

describe('RingCalculator', () => {
    const rings = new RingCalculator(lookup)
    const sessions = [
        session(
            {
                date: '2026-12-07',
                sets: { step: [10, 10, 10], plank: [40, 40] },
            },
            goals
        ),
        session({ date: '2026-12-09', sets: { step: [10, 5] } }, goals),
        session({ date: '2026-12-12', sets: { plank: [20] } }, goals),
    ]

    it('computes volume, achievement over performed sets, and consistency for the week', () => {
        const week = rings.week(plan, sessions)
        expect(week).toMatchObject({
            plannedSets: 15,
            completedSets: 8,
            plannedDays: 3,
            trainedDays: 3,
        })
        expect(week.volume).toBeCloseTo(8 / 15)
        expect(week.achievement).toBeCloseTo((6 + 0.5 + 0.5) / 8)
        expect(week.consistency).toBe(1)
    })

    it('marks unplanned training with a star and scores a day against its own plan', () => {
        const sat = rings.day(day('2026-12-12'), plan, sessions)
        expect(sat).toMatchObject({
            extra: true,
            planned: false,
            consistency: 0,
            completedSets: 1,
        })
        const mon = rings.day(day('2026-12-07'), plan, sessions)
        expect(mon).toMatchObject({
            extra: false,
            planned: true,
            volume: 1,
            achievement: 1,
            consistency: 1,
        })
        const fri = rings.day(day('2026-12-11'), plan, sessions)
        expect(fri).toMatchObject({
            planned: true,
            volume: 0,
            achievement: 0,
            consistency: 0,
        })
        expect(rings.day(day('2026-12-20'), undefined, sessions)).toMatchObject(
            { planned: false, extra: false, volume: 0 }
        )
    })
})

describe('MonthCalendarBuilder', () => {
    it('lays out a month grid with mini rings and week summaries', () => {
        const sessions = [
            session(
                { date: '2026-12-07', sets: { step: [10, 10, 10] } },
                goals
            ),
        ]
        const v2 = stepGoal
            .revise(
                asId('sp-step-2'),
                { target: { type: 'reps', reps: 11 } },
                { validFrom: day('2026-12-14'), source: 'rule' },
                motion('step-up')
            )
            .unwrap()
        const month = new MonthCalendarBuilder(lookup).build(
            day('2026-12-19'),
            'mon',
            [plan],
            sessions,
            histories(stepGoal, v2, plankGoal).values()
        )
        expect(month).toMatchObject({ year: 2026, month: 12 })
        expect(month.weeks[0]?.weekStart.toString()).toBe('2026-11-30')
        expect(month.weeks.at(-1)?.days.at(-1)?.date.toString()).toBe(
            '2027-01-03'
        )
        expect(month.weeks).toHaveLength(5)
        expect(month.weeks[0]?.days[0]?.inMonth).toBe(false)
        const second = month.weeks[1]
        expect(second?.rings?.plannedSets).toBe(15)
        expect(second?.days[0]?.rings.completedSets).toBe(3)
        expect(month.weeks[2]?.changedGoals).toBe(1)
        expect(month.weeks[2]?.rings).toBeUndefined()
        expect(weekdayHeaders('sun')).toEqual([
            '일',
            '월',
            '화',
            '수',
            '목',
            '금',
            '토',
        ])
    })
})

describe('PersonalRecords', () => {
    const records = new PersonalRecords('mon')
    const sessions = [
        session(
            { date: '2026-11-30', sets: { step: [10, 12], plank: [40] } },
            goals
        ),
        session(
            { date: '2026-12-07', sets: { step: [14, 9], plank: [35] } },
            goals
        ),
        session({ date: '2026-12-09', sets: { step: [10] } }, goals),
    ]
    it('tracks most reps, longest hold and best week', () => {
        const step = records.compute(sessions).get(stepGoal.exerciseId)
        expect(step?.mostReps).toMatchObject({ value: 14 })
        expect(step?.mostReps?.date.toString()).toBe('2026-12-07')
        expect(step?.bestWeek).toMatchObject({ value: 33 })
        expect(
            records.compute(sessions).get(plankGoal.exerciseId)?.longestHold
                ?.value
        ).toBe(40)
    })
    it('announces only records that beat an earlier week', () => {
        expect(records.newIn(day('2026-12-07'), sessions)).toEqual([
            {
                exerciseId: stepGoal.exerciseId,
                kind: 'mostReps',
                value: 14,
                previous: 12,
            },
            {
                exerciseId: stepGoal.exerciseId,
                kind: 'bestWeek',
                value: 33,
                previous: 22,
            },
        ])
        expect(records.newIn(day('2026-11-30'), sessions)).toEqual([])
    })
})

describe('MuscleBalance', () => {
    it('weights primary 1.0 and secondary 0.5 and flags groups falling behind', () => {
        const byId = new Map(
            [motion('step-up'), exercise('plank')].map((e) => [e.id, e])
        )
        const shares = new MuscleBalance().week(
            day('2026-12-07'),
            [
                session(
                    {
                        date: '2026-12-07',
                        sets: { step: [10, 10, 10, 10], plank: [40] },
                    },
                    goals
                ),
            ],
            (id) => byId.get(id)
        )
        const quads = shares.find((s) => s.group === 'quads')
        expect(quads?.sets).toBe(4)
        expect(shares[0]?.sets).toBeGreaterThanOrEqual(shares.at(-1)?.sets ?? 0)
        expect(shares.some((s) => s.lacking)).toBe(true)
        expect(
            new MuscleBalance().week(day('2026-12-07'), [], () => undefined)
        ).toEqual([])
    })
})

describe('ExerciseTrendBuilder', () => {
    it('builds weekly volumes with markers and a robust line', () => {
        const sessions = [
            session({ date: '2026-11-23', sets: { step: [10, 10] } }, goals),
            session(
                { date: '2026-11-30', sets: { step: [10, 10, 10] } },
                goals
            ),
            session(
                { date: '2026-12-07', sets: { step: [12, 12, 12] } },
                goals
            ),
        ]
        const v2 = stepGoal
            .revise(
                asId('v2'),
                { target: { type: 'reps', reps: 12 } },
                { validFrom: day('2026-12-07'), source: 'rule' },
                motion('step-up')
            )
            .unwrap()
        const trend = new ExerciseTrendBuilder().build(
            stepGoal.exerciseId,
            day('2026-12-07'),
            4,
            sessions,
            new GoalHistory(stepGoal.exerciseId, [stepGoal, v2])
        )
        expect(trend.weeks.map((w) => w.volume)).toEqual([0, 20, 30, 36])
        expect(trend.weeks.map((w) => w.goalChanged)).toEqual([
            false,
            false,
            false,
            true,
        ])
        expect(trend.line?.slope).toBeGreaterThan(0)
        expect(trend.weeks[3]?.range).toBeUndefined()
        expect(
            new ExerciseTrendBuilder().build(
                stepGoal.exerciseId,
                day('2026-12-07'),
                2,
                []
            ).line
        ).toBeUndefined()
    })
})

describe('WeeklyFeedbackComposer', () => {
    const composer = new WeeklyFeedbackComposer()

    function review(days: DayLog[]) {
        const input = {
            plan,
            exercises: [motion('step-up'), exercise('plank')],
            histories: histories(stepGoal, plankGoal),
            sessions: days.map((d) => session(d, goals)),
        }
        const r = new WeeklyReviewComposer()
            .compose(input, new SequentialIdGenerator())
            .unwrap()
        return {
            r,
            rings: new RingCalculator(lookup).week(plan, input.sessions),
            histories: input.histories,
        }
    }

    it('writes the three sentences and one line per exercise', () => {
        const {
            r,
            rings,
            histories: h,
        } = review(
            ['2026-12-07', '2026-12-09', '2026-12-11'].map((date) => ({
                date,
                sets: { step: [12, 12, 12], plank: [40, 40] },
                rpe: 6,
            }))
        )
        const fb = composer.compose(r, rings, h)
        expect(fb.sentences[0]).toBe(
            '이번 주는 계획한 3일 중 3일 운동했고, 세트 목표의 100%를 채웠어요.'
        )
        expect(fb.sentences[1]).toBe('계획한 날을 하루도 빠지지 않았어요.')
        expect(fb.sentences[2]).toBe('다음 주에는 스텝업 세트당 +1회로 올려요.')
        expect(fb.perExercise).toEqual([
            '스텝업: 목표 달성, 다음 주 세트당 +1회',
            '플랭크: 목표 달성, 다음 주 +4초',
        ])
        expect(fb.recountHints).toEqual([])
    })

    it('suggests re-recording a motion when corrections exceed 15 % of counted reps', () => {
        const {
            r,
            rings,
            histories: h,
        } = review([
            {
                date: '2026-12-07',
                sets: { step: [10, 10, 10] },
                corrections: 2,
                rpe: 6,
            },
        ])
        const fb = composer.compose(r, rings, h)
        expect(fb.recountHints).toEqual([
            '스텝업: 카운트 보정이 많았어요, 동작을 다시 등록해 보세요.',
        ])
        expect(fb.sentences[2]).toBe('다음 주는 주 3일 대신 1일로 줄일까요?')
        expect(fb.perExercise[1]).toBe(
            '플랭크: 이번 주는 못 했어요, 다음 주 유지'
        )
    })

    it('explains a pain stop kindly', () => {
        const {
            r,
            rings,
            histories: h,
        } = review(
            ['2026-12-07', '2026-12-09'].map((date) => ({
                date,
                sets: { step: [10, 10, 10], plank: [40, 40] },
                rpe: 6,
                light: 'red' as const,
                painful: ['step'],
            }))
        )
        const fb = composer.compose(r, rings, h)
        expect(fb.sentences[2]).toBe(
            '스텝업은 통증 때문에 다음 주에 쉬어 가요. 계속 아프면 전문가와 상담해 보세요.'
        )
        expect(changePhrase(r.diffs[0]!)).toBe('통증으로 휴식')
    })
})

describe('josa', () => {
    it('picks the particle by the final sound', () => {
        expect(josa('스쿼트', '은/는')).toBe('스쿼트는')
        expect(josa('스텝업', '은/는')).toBe('스텝업은')
        expect(josa('스텝업', '으로/로')).toBe('스텝업으로')
        expect(josa('하늘', '으로/로')).toBe('하늘로')
        expect(josa('플랭크', '을/를')).toBe('플랭크를')
        expect(josa('세트 +1', '으로/로')).toBe('세트 +1로')
        expect(josa('+3', '으로/로')).toBe('+3으로')
        expect(josa('Plank', '이/가')).toBe('Plank가')
        expect(josa('', '과/와')).toBe('와')
    })
})

describe('feedback sentences for every action (trial #2, m2)', () => {
    const base = {
        exerciseId: asId<'Exercise'>('ex.squat'),
        name: '스쿼트',
        before: { sets: 3, target: { type: 'reps' as const, reps: 10 } },
        changed: true,
    }
    const after = (
        o: Partial<{
            exerciseId: string
            name: string
            sets: number
            reps: number
        }> = {}
    ) => ({
        exerciseId: asId<'Exercise'>(o.exerciseId ?? 'ex.squat'),
        name: o.name ?? '스쿼트',
        sets: o.sets ?? 3,
        target: { type: 'reps' as const, reps: o.reps ?? 10 },
    })
    const d = (action: string, a?: ReturnType<typeof after>) => ({
        ...base,
        ...(a ? { after: a } : {}),
        decision: {
            exerciseId: base.exerciseId,
            ruleId: 'x',
            action: action as never,
            reason: '',
        },
    })
    it.each([
        [
            'increase',
            after({ reps: 12 }),
            '세트당 +2회',
            '다음 주에는 스쿼트 세트당 +2회로 올려요.',
        ],
        [
            'decrease',
            after({ reps: 9 }),
            '세트당 −1회',
            '다음 주에는 스쿼트 세트당 −1회로 맞춰요.',
        ],
        [
            'addSet',
            after({ sets: 4 }),
            '세트 +1',
            '다음 주에는 스쿼트를 한 세트 더 해요.',
        ],
        [
            'deload',
            after({ sets: 2 }),
            '회복 주간',
            '다음 주는 스쿼트 회복 주간이에요.',
        ],
        [
            'restore',
            after({ sets: 3, reps: 13 }),
            '이전 목표로 복귀',
            '회복 주간을 마쳤어요. 다음 주에는 스쿼트 이전 목표로 돌아가요.',
        ],
        [
            'switchHarder',
            after({ exerciseId: 'ex.lunge', name: '리버스 런지' }),
            '리버스 런지로 변경',
            '다음 주에는 스쿼트를 리버스 런지로 바꿔서 해요.',
        ],
        [
            'switchEasier',
            after({ exerciseId: 'ex.sit', name: '의자 앉았다 일어서기' }),
            '의자 앉았다 일어서기로 가볍게',
            '스쿼트는 통증 때문에 다음 주에 의자 앉았다 일어서기로 가볍게 해요. 계속 아프면 전문가와 상담해 보세요.',
        ],
        [
            'remove',
            undefined,
            '휴식',
            '스쿼트는 통증 때문에 다음 주에 쉬어 가요. 계속 아프면 전문가와 상담해 보세요.',
        ],
        [
            'resume',
            after({ reps: 7 }),
            '가볍게 다시 시작',
            '쉬었던 스쿼트를 다음 주에 가볍게 다시 시작해요. 다시 아프면 전문가와 상담해 보세요.',
        ],
    ] as const)('%s', (action, a, phrase, sentence) => {
        const diff = d(action, a)
        expect(changePhrase(diff)).toBe(phrase)
        expect(changeSentence(diff)).toBe(sentence)
    })
})

describe('calendar rows against plans that do not line up (trial #2, m1)', () => {
    it('scores a Sunday-start row from the Monday plans it overlaps, and prefers the active plan', () => {
        const sessions = ['2026-12-07', '2026-12-09', '2026-12-11'].map(
            (date) =>
                session(
                    { date, sets: { step: [10, 10, 10], plank: [40, 40] } },
                    goals
                )
        )
        const month = new MonthCalendarBuilder(lookup).build(
            day('2026-12-19'),
            'sun',
            [plan],
            sessions,
            []
        )
        const row = (start: string) =>
            month.weeks.find((w) => w.weekStart.toString() === start)
        expect(row('2026-12-06')?.rings).toMatchObject({
            plannedDays: 3,
            trainedDays: 3,
            completedSets: 15,
            consistency: 1,
        })
        expect(row('2026-12-13')?.rings).toBeUndefined()
        const archived = WeekPlan.create({
            ...plan.toProps(),
            id: asId('old'),
            status: 'archived',
            days: { ...plan.days, tue: [stepGoal.id] },
        }).unwrap()
        expect(planOn([archived, plan], day('2026-12-08'))?.id).toBe('p1')
        expect(planOn([archived], day('2026-12-08'))?.id).toBe('old')
        const both = new MonthCalendarBuilder(lookup).build(
            day('2026-12-19'),
            'mon',
            [archived, plan],
            sessions,
            []
        )
        expect(both.weeks[1]?.rings).toMatchObject({
            plannedDays: 3,
            consistency: 1,
        })
    })
})
