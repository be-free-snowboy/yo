import type { Result, ValidationError } from '@yo/domain'
import { describe, expect, it } from 'vitest'
import {
    ActionPlanCodec,
    ExerciseCodec,
    MotionTemplateCodec,
    SessionCodec,
    SetPieceCodec,
    WeekPlanCodec,
} from '../records'
import {
    actionPlan,
    fullSession,
    plan,
    pieceId,
    stepUpExercise,
    template,
    timeGoal,
    timerExercise,
} from './fixtures'

function codeOf(result: Result<unknown, ValidationError>): string {
    return result.match({ ok: () => 'ok', err: (e) => e.code })
}

const BAD_ID = 'bad id with spaces'

describe('record codecs validate every id, date and score', () => {
    it('exercise', () => {
        const codec = new ExerciseCodec()
        const data = codec.toData(stepUpExercise())
        expect(codeOf(codec.toDomain(data))).toBe('ok')
        expect(codeOf(codec.toDomain({ ...data, id: BAD_ID }))).toBe(
            'id.invalid'
        )
        for (const key of ['easierVariantId', 'harderVariantId'] as const)
            expect(
                codeOf(
                    codec.toDomain({
                        ...data,
                        progression: { ...data.progression, [key]: BAD_ID },
                    })
                )
            ).toBe('id.invalid')
        expect(
            codeOf(codec.toDomain({ ...data, motionTemplateId: BAD_ID }))
        ).toBe('id.invalid')
    })

    it('motion template', () => {
        const codec = new MotionTemplateCodec()
        const t = template()
        const fields = codec.toFields(t)
        expect(codeOf(codec.toDomain(fields, t.frames))).toBe('ok')
        expect(
            codeOf(codec.toDomain({ ...fields, id: BAD_ID }, t.frames))
        ).toBe('id.invalid')
        expect(
            codeOf(codec.toDomain({ ...fields, exerciseId: BAD_ID }, t.frames))
        ).toBe('id.invalid')
        expect(
            codeOf(
                codec.toDomain(
                    { ...fields, signal: { ...fields.signal, kind: 'speed' } },
                    t.frames
                )
            )
        ).toBe('signal.kind')
    })

    it('set piece', () => {
        const codec = new SetPieceCodec()
        const exercise = timerExercise()
        const data = codec.toData(timeGoal(exercise, 'sp.1', '2026-03-01'))
        expect(codeOf(codec.toDomain(data, exercise))).toBe('ok')
        expect(codeOf(codec.toDomain({ ...data, id: BAD_ID }, exercise))).toBe(
            'id.invalid'
        )
        expect(
            codeOf(codec.toDomain({ ...data, exerciseId: BAD_ID }, exercise))
        ).toBe('id.invalid')
        expect(
            codeOf(
                codec.toDomain({ ...data, validFrom: '2026-13-01' }, exercise)
            )
        ).toBe('date.invalid')
    })

    it('week plan', () => {
        const codec = new WeekPlanCodec()
        const data = codec.toData(
            plan('p.1', '2026-03-02', 'active', { mon: [pieceId('sp.1')] })
        )
        expect(codeOf(codec.toDomain(data))).toBe('ok')
        expect(codeOf(codec.toDomain({ ...data, id: BAD_ID }))).toBe(
            'id.invalid'
        )
        expect(codeOf(codec.toDomain({ ...data, weekStart: 'monday' }))).toBe(
            'date.invalid'
        )
        expect(
            codeOf(
                codec.toDomain({
                    ...data,
                    days: { ...data.days, tue: [BAD_ID] },
                })
            )
        ).toBe('id.invalid')
    })

    it('session and set logs', () => {
        const codec = new SessionCodec()
        const data = codec.toData(fullSession())
        const log = data.setLogs[0]!
        expect(codeOf(codec.toDomain(data))).toBe('ok')
        const cases: [Partial<typeof data>, string][] = [
            [{ id: BAD_ID }, 'id.invalid'],
            [{ date: '2026-02-29' }, 'date.invalid'],
            [{ planId: BAD_ID }, 'id.invalid'],
            [
                { readiness: { sleep: 4, fatigue: 1, pain: 0 } },
                'readiness.level',
            ],
            [{ painAfter: -1 }, 'pain.out_of_range'],
            [{ painNextMorning: 11 }, 'pain.out_of_range'],
            [{ setLogs: [{ ...log, sessionId: BAD_ID }] }, 'id.invalid'],
            [{ setLogs: [{ ...log, exerciseId: BAD_ID }] }, 'id.invalid'],
            [{ setLogs: [{ ...log, setPieceId: BAD_ID }] }, 'id.invalid'],
            [{ setLogs: [{ ...log, sessionId: 'other' }] }, 'session.logs'],
            [{ endedAt: 0 }, 'session.time'],
        ]
        for (const [change, code] of cases)
            expect(codeOf(codec.toDomain({ ...data, ...change }))).toBe(code)
    })

    it('action plan', () => {
        const codec = new ActionPlanCodec()
        const data = codec.toData(actionPlan('ap.1', 'mon', '07:00'))
        expect(codeOf(codec.toDomain(data))).toBe('ok')
        expect(codeOf(codec.toDomain({ ...data, id: BAD_ID }))).toBe(
            'id.invalid'
        )
    })
})
