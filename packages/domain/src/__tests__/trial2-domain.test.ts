import { describe, expect, it } from 'vitest'
import {
    GoalHistory,
    SECONDS_PER_REP,
    Session,
    SetLogs,
    WeekPlan,
    asId,
    emptyWeekDays,
} from '../index'
import { day, motionExercise, repsPiece, template } from './fixtures'

describe('GoalHistory.revise (trial #2, M11)', () => {
    it('stamps the next revision of the whole history, so a branch edit cannot collide', () => {
        const v1 = repsPiece(15)
        const h1 = new GoalHistory(v1.exerciseId, [v1])
        const v2 = h1
            .revise(
                v1,
                asId('sp-2'),
                { target: { type: 'reps', reps: 16 } },
                { validFrom: day('2026-12-21'), source: 'rule' },
                motionExercise()
            )
            .unwrap()
        const h2 = h1.append(v2)
        // Mid-week user edit of the goal still in effect (v1) while v2 waits for next week.
        const edit = h2
            .revise(
                v1,
                asId('sp-3'),
                { sets: 2 },
                { validFrom: day('2026-12-16'), source: 'user' },
                motionExercise()
            )
            .unwrap()
        expect(edit.revision).toBe(3)
        expect(edit.supersedes).toBe(v1.id)
        const h3 = h2.append(edit)
        expect(h3.currentAt(day('2026-12-17'))?.id).toBe('sp-3')
        expect(h3.currentAt(day('2026-12-21'))?.id).toBe('sp-2')
        expect(() =>
            h3.revise(
                repsPiece(9)
                    .revise(
                        asId('x'),
                        {},
                        { validFrom: day('2026-12-30'), source: 'user' },
                        motionExercise()
                    )
                    .unwrap(),
                asId('y'),
                {},
                { validFrom: day('2026-12-30'), source: 'user' },
                motionExercise()
            )
        ).toThrow(/not part of this history/)
    })

    it('refuses an explicit revision that is not newer than its parent', () => {
        const v1 = repsPiece(15)
        expect(
            v1.revise(
                asId('sp-2'),
                {},
                { validFrom: day('2026-12-21'), source: 'rule', revision: 1 },
                motionExercise()
            ).ok
        ).toBe(false)
    })

    it('rejects a version that supersedes something outside the history', () => {
        const v1 = repsPiece(15)
        const v2 = v1
            .revise(
                asId('sp-2'),
                {},
                { validFrom: day('2026-12-21'), source: 'rule' },
                motionExercise()
            )
            .unwrap()
        expect(() => new GoalHistory(v1.exerciseId, [v2])).toThrow(
            /supersedes sp-step-1/
        )
    })

    it('turns the reps goal into a timed goal when the motion template is removed (trial #2, m10)', () => {
        const v1 = repsPiece(15)
        const plain = motionExercise().withoutMotionTemplate()
        expect(v1.isCompatibleWith(plain)).toBe(false)
        const history = new GoalHistory(v1.exerciseId, [v1])
        const timed = history
            .convertToTimed(
                v1,
                asId('sp-t'),
                {
                    validFrom: day('2026-12-21'),
                    source: 'rule',
                    reason: '동작 등록이 없어져 시간 목표로 바꿨어요.',
                },
                plain
            )
            .unwrap()
        expect(timed.target).toEqual({ type: 'time', seconds: 45 })
        expect(15 * SECONDS_PER_REP).toBe(45)
        expect(timed.isCompatibleWith(plain)).toBe(true)
        expect(timed.sets).toBe(v1.sets)
        // Historical reps version remains readable in the history.
        expect(
            history
                .append(timed)
                .all()
                .map((v) => v.target.type)
        ).toEqual(['reps', 'time'])
    })
})

describe('WeekPlan.replaceSetPiece (trial #2, m9)', () => {
    it('does not duplicate a goal already on the day and keeps the plan frozen', () => {
        const plan = WeekPlan.create({
            id: asId('p'),
            weekStart: day('2026-12-14'),
            days: {
                ...emptyWeekDays(),
                mon: [asId('a'), asId('b')],
                wed: [asId('a')],
            },
            status: 'active',
        }).unwrap()
        const next = plan.replaceSetPiece(asId('a'), asId('b'))
        expect(next.days.mon).toEqual(['b'])
        expect(next.days.wed).toEqual(['b'])
        expect(Object.isFrozen(next.days.mon)).toBe(true)
        expect(Object.isFrozen(next.days)).toBe(true)
    })
})

describe('Session pain per exercise (trial #2, M8)', () => {
    const log = (exerciseId: string, setPieceId: string) =>
        SetLogs.create({
            sessionId: asId('s'),
            exerciseId: asId(exerciseId),
            setPieceId: asId(setPieceId),
            setIndex: 0,
            achieved: 10,
            target: 10,
            targetType: 'reps',
            countedBy: 'manual',
            corrections: 0,
            startedAt: 0,
            endedAt: 1,
        }).unwrap()
    const session = () =>
        Session.restore({
            id: asId('s'),
            date: day('2026-12-14'),
            startedAt: 0,
            minimal: false,
            light: 'red',
            setLogs: [log('ex-a', 'sp-a'), log('ex-b', 'sp-b')],
        }).unwrap()

    it('applies the light to every exercise until the user names the painful one', () => {
        const s = session()
        expect([s.lightFor(asId('ex-a')), s.lightFor(asId('ex-b'))]).toEqual([
            'red',
            'red',
        ])
        const named = s
            .withPainfulExercises([asId('ex-b'), asId('ex-b')])
            .unwrap()
        expect(named.painfulExercises).toEqual(['ex-b'])
        expect([
            named.lightFor(asId('ex-a')),
            named.lightFor(asId('ex-b')),
        ]).toEqual(['green', 'red'])
        expect(s.withPainfulExercises([asId('ex-z')]).ok).toBe(false)
    })

    it('carries the adjusted-dose flag on set logs (trial #2, M4)', () => {
        const adjusted = SetLogs.create({
            ...log('ex-a', 'sp-a'),
            adjusted: true,
        }).unwrap()
        expect(adjusted.adjusted).toBe(true)
        expect(log('ex-a', 'sp-a').adjusted).toBeUndefined()
    })
})

describe('MotionTemplate immutability and starter flag (trial #1 m6, trial #2 m8)', () => {
    it('never hands out its frames buffer, and knows when it is an uncalibrated starter', () => {
        const recorded = template().unwrap()
        const copy = recorded.frames
        copy[0] = 42
        expect(recorded.frames[0]).toBe(0)
        expect(recorded.isStarter()).toBe(false)
        expect(recorded.frameCount).toBe(2)
        const starter = template({ frames: new Float32Array(0) }).unwrap()
        expect(starter.isStarter()).toBe(true)
        expect(starter.toProps().frames).toHaveLength(0)
    })
})
