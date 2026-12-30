import { describe, expect, it } from 'vitest'
import { PainScore, ReadinessChecks } from '@yo/domain'
import {
    MinimumSessionBuilder,
    PainTrafficLight,
    ReadinessAdjuster,
    ReadinessAssessor,
    WorkoutProgram,
} from '../index'
import { repsItem, timeItem } from './fixtures'

const pain = (n: number) => PainScore.of(n)

describe('PainTrafficLight', () => {
    const light = new PainTrafficLight()
    it.each([
        [{ after: pain(0) }, 'green'],
        // trial #2, M7: green needs the morning back at baseline; baseline never widens green.
        [{ after: pain(1), nextMorning: pain(2) }, 'yellow'],
        [{ after: pain(2), nextMorning: pain(2) }, 'yellow'],
        [{ after: pain(5), nextMorning: pain(5), baseline: 5 }, 'yellow'],
        [{ after: pain(2), nextMorning: pain(1), baseline: 1 }, 'green'],
        [{ after: pain(2) }, 'green'],
        [{ after: pain(3) }, 'yellow'],
        [{ after: pain(5) }, 'yellow'],
        [{ after: pain(6) }, 'red'],
        [{ after: pain(1), nextMorning: pain(3) }, 'red'],
        [{ after: pain(2), nextMorning: pain(3) }, 'yellow'],
        [{ after: pain(2), nextMorning: pain(3), baseline: 3 }, 'green'],
        [{ after: pain(4), nextMorning: pain(1) }, 'yellow'],
        [{ after: pain(1), nextMorning: pain(7) }, 'red'],
        [{ after: pain(4), baseline: 4 }, 'yellow'],
        [{ after: pain(6), baseline: 6 }, 'red'],
    ] as const)('%o → %s', (report, expected) => {
        expect(light.classify(report).light).toBe(expected)
    })

    it('classifies all 2,904 combinations of pain scores, usual pain medians, and missing answers', () => {
        const scores = Array.from({ length: 11 }, (_, n) => pain(n))
        const mornings = [undefined, ...scores]
        // An even number of integer readiness scores can have a half-integer median.
        const baselines = [
            undefined,
            ...Array.from({ length: 21 }, (_, n) => n / 2),
        ]
        for (const after of scores) {
            for (const nextMorning of mornings) {
                for (const baseline of baselines) {
                    const report = {
                        after,
                        ...(nextMorning === undefined ? {} : { nextMorning }),
                        ...(baseline === undefined ? {} : { baseline }),
                    }
                    const morning = nextMorning ?? 0
                    const red = after >= 6 || morning >= Math.min(6, after + 2)
                    const green = after <= 2 && morning <= (baseline ?? 0)
                    const verdict = light.classify(report)
                    expect(verdict, JSON.stringify(report)).toMatchObject({
                        light: red ? 'red' : green ? 'green' : 'yellow',
                        seekAdvice: red,
                    })
                    expect(verdict.reason.trim()).not.toBe('')
                }
            }
        }
    })

    it('recommends professional advice only on red, and policies are configurable', () => {
        expect(light.classify({ after: pain(7) })).toMatchObject({
            seekAdvice: true,
        })
        expect(light.classify({ after: pain(3) }).seekAdvice).toBe(false)
        const strict = new PainTrafficLight({
            greenMax: 1,
            yellowMax: 3,
            morningRiseRed: 1,
        })
        expect(strict.classify({ after: pain(4) }).light).toBe('red')
        expect(
            strict.classify({ after: pain(1), nextMorning: pain(2) }).light
        ).toBe('red')
    })
})

describe('Readiness', () => {
    const assessor = new ReadinessAssessor()
    const check = (sleep: number, fatigue: number, p: number) =>
        ReadinessChecks.parse({ sleep, fatigue, pain: p }).unwrap()

    it('classifies the three taps', () => {
        expect(assessor.assess(check(1, 1, 0))).toMatchObject({
            level: 'good',
            suggestMinimum: false,
        })
        expect(assessor.assess(check(2, 1, 0)).level).toBe('good')
        expect(assessor.assess(check(2, 2, 0)).level).toBe('caution')
        expect(assessor.assess(check(3, 1, 0)).level).toBe('caution')
        expect(assessor.assess(check(1, 1, 3)).level).toBe('caution')
        expect(assessor.assess(check(3, 3, 0))).toMatchObject({
            level: 'poor',
            suggestMinimum: true,
        })
        expect(assessor.assess(check(1, 1, 5))).toMatchObject({
            level: 'poor',
            reason: '통증이 있어서 오늘은 가볍게 해요.',
        })
    })

    it("changes only today's dose, with a reason, never the goal (P2)", () => {
        const adjuster = new ReadinessAdjuster()
        const squat = repsItem('squat', 10, 3)
        const plank = timeItem('plank', 30, 1)
        expect(
            adjuster.adjust([squat], assessor.assess(check(1, 1, 0)))
        ).toEqual([squat])
        const [cautionSquat, cautionPlank] = adjuster.adjust(
            [squat, plank],
            assessor.assess(check(2, 2, 0))
        )
        expect(cautionSquat?.dose).toMatchObject({
            sets: 2,
            target: { type: 'reps', reps: 10 },
        })
        expect(cautionPlank?.dose.sets).toBe(1)
        expect(cautionSquat?.adjustment).toBe(
            '컨디션에 맞춰 세트를 하나 줄였어요.'
        )
        expect(cautionSquat?.setPiece).toBe(squat.setPiece)
        const [poor] = adjuster.adjust([squat], assessor.assess(check(3, 3, 0)))
        expect(poor?.dose).toMatchObject({ sets: 2, target: { reps: 8 } })
        const easier = repsItem('sit-to-stand', 10, 3)
        const [swapped] = adjuster.adjust(
            [squat],
            assessor.assess(check(3, 3, 0)),
            () => easier
        )
        expect(swapped?.exercise.id).toBe(easier.exercise.id)
        expect(swapped?.adjustment).toContain('대신')
        // The adjusted program is still valid.
        expect(WorkoutProgram.create([poor!, swapped!]).ok).toBe(true)
    })
})

describe('MinimumSessionBuilder', () => {
    it('fits the 5-minute budget: one set each, short rests, shrunk targets, dropping from the end', () => {
        const items = [
            repsItem('squat', 12, 3),
            timeItem('plank', 45, 3),
            repsItem('glute-bridge', 15, 3),
            timeItem('side-plank', 30, 3),
            repsItem('step-up', 15, 3),
        ]
        const minimal = new MinimumSessionBuilder().build(items)
        expect(
            WorkoutProgram.estimateTotalSeconds(minimal)
        ).toBeLessThanOrEqual(300)
        expect(
            minimal.every((i) => i.dose.sets === 1 && i.dose.restSec === 15)
        ).toBe(true)
        expect(
            minimal.every((i) => i.adjustment === '바쁜 날 5분 버전이에요.')
        ).toBe(true)
        expect(minimal.length).toBeGreaterThan(2)
        expect(WorkoutProgram.create(minimal).ok).toBe(true)
        const tight = new MinimumSessionBuilder({ budgetSeconds: 20 }).build(
            items
        )
        expect(tight).toHaveLength(1)
        expect(tight[0]?.dose.target).toEqual({ type: 'reps', reps: 8 })
        expect(new MinimumSessionBuilder().build([])).toEqual([])
    })
})

describe('trial #2 wellbeing fixes', () => {
    it('a caution day trims strength work only (m4)', () => {
        const check = ReadinessChecks.parse({
            sleep: 2,
            fatigue: 2,
            pain: 0,
        }).unwrap()
        const assessment = new ReadinessAssessor().assess(check)
        const step = repsItem('step-up', 10, 3)
        const plank = timeItem('plank', 30, 3)
        const squat = repsItem('squat', 10, 3)
        const [s, p, q] = new ReadinessAdjuster().adjust(
            [step, plank, squat],
            assessment
        )
        expect(s).toBe(step)
        expect(p).toBe(plank)
        expect(q?.dose.sets).toBe(2)
    })

    it('the minimum session never exceeds its budget, even when nothing fits (m7)', () => {
        const march = timeItem('march', 1200, 3)
        const [only] = new MinimumSessionBuilder().build([march])
        expect(
            WorkoutProgram.estimateTotalSeconds([only!])
        ).toBeLessThanOrEqual(300)
        expect(only?.dose.target).toEqual({ type: 'time', seconds: 300 })
        const [tiny] = new MinimumSessionBuilder({ budgetSeconds: 10 }).build([
            repsItem('squat', 20, 3),
        ])
        expect(
            WorkoutProgram.estimateTotalSeconds([tiny!])
        ).toBeLessThanOrEqual(10)
    })
})
