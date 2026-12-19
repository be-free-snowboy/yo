import { describe, expect, it } from 'vitest'
import {
    ActionPlans,
    PainScore,
    ReadinessChecks,
    Rpe,
    Session,
    SetLogs,
    UserProfile,
    WeekPlan,
    asId,
    emptyWeekDays,
    type SetLog,
} from '../index'
import { day } from './fixtures'

const plan = () =>
    WeekPlan.create({
        id: asId('plan-1'),
        weekStart: day('2026-12-14'),
        days: {
            ...emptyWeekDays(),
            mon: [asId('sp-a')],
            wed: [asId('sp-a'), asId('sp-b')],
            fri: [asId('sp-b')],
        },
        status: 'proposed',
    }).unwrap()

describe('WeekPlan', () => {
    it('answers what is planned when', () => {
        const p = plan()
        expect(p.weekEnd.toString()).toBe('2026-12-20')
        expect(p.plannedDays()).toEqual(['mon', 'wed', 'fri'])
        expect(p.plannedDates().map(String)).toEqual([
            '2026-12-14',
            '2026-12-16',
            '2026-12-18',
        ])
        expect(p.setPiecesOn('wed')).toEqual(['sp-a', 'sp-b'])
        expect(p.setPiecesOnDate(day('2026-12-16'))).toEqual(['sp-a', 'sp-b'])
        expect(p.setPiecesOnDate(day('2026-12-23'))).toEqual([])
        expect(p.allSetPieceIds()).toEqual(['sp-a', 'sp-b'])
        expect(
            p.contains(day('2026-12-20')) && !p.contains(day('2026-12-21'))
        ).toBe(true)
    })

    it('handles weeks that start on Sunday', () => {
        const p = WeekPlan.create({
            ...plan().toProps(),
            weekStart: day('2026-12-13'),
        }).unwrap()
        expect(p.plannedDates().map(String)).toEqual([
            '2026-12-14',
            '2026-12-16',
            '2026-12-18',
        ])
    })

    it('rejects duplicates and follows its lifecycle', () => {
        expect(
            WeekPlan.create({
                ...plan().toProps(),
                days: { ...emptyWeekDays(), mon: [asId('a'), asId('a')] },
            }).ok
        ).toBe(false)
        const active = plan().activate().unwrap()
        expect(active.status).toBe('active')
        expect(active.activate().ok).toBe(false)
        expect(active.withDay('tue', []).ok).toBe(false)
        expect(active.archive().status).toBe('archived')
        expect(active.archive().archive().status).toBe('archived')
        expect(
            plan()
                .withDay('tue', [asId('sp-c')])
                .unwrap()
                .plannedDays()
        ).toEqual(['mon', 'tue', 'wed', 'fri'])
        expect(
            plan()
                .replaceSetPiece(asId('sp-a'), asId('sp-a2'))
                .setPiecesOn('wed')
        ).toEqual(['sp-a2', 'sp-b'])
        expect(
            WeekPlan.create({ ...plan().toProps(), rationale: '회복 주간' })
                .unwrap()
                .toProps().rationale
        ).toBe('회복 주간')
    })
})

const log = (overrides: Partial<SetLog> = {}): SetLog =>
    SetLogs.create({
        sessionId: asId('ses-1'),
        exerciseId: asId('ex-step'),
        setPieceId: asId('sp-a'),
        setIndex: 0,
        achieved: 15,
        target: 15,
        targetType: 'reps',
        countedBy: 'camera',
        corrections: 0,
        startedAt: 1000,
        endedAt: 60_000,
        ...overrides,
    }).unwrap()

describe('SetLog', () => {
    it('validates and computes achievement', () => {
        expect(SetLogs.achievement(log({ achieved: 10 }))).toBeCloseTo(10 / 15)
        expect(SetLogs.achievement(log({ achieved: 20 }))).toBe(1)
        expect(SetLogs.met(log())).toBe(true)
        const bad: [Partial<SetLog>, string][] = [
            [{ setIndex: -1 }, 'set_log.index'],
            [{ achieved: 1.5 }, 'set_log.achieved'],
            [{ target: 0 }, 'set_log.target'],
            [{ corrections: -1 }, 'set_log.corrections'],
            [{ targetType: 'time' }, 'set_log.counted_by'],
            [{ countedBy: 'timer' }, 'set_log.counted_by'],
            [{ endedAt: 0 }, 'set_log.time'],
            [{ avgHz: -1 }, 'set_log.avg_hz'],
            [{ range: Number.POSITIVE_INFINITY }, 'set_log.range'],
            [{ avgHz: Number.POSITIVE_INFINITY }, 'set_log.avg_hz'],
            [{ countedBy: 'magic' as never }, 'set_log.counted_by'],
            [{ targetType: 'distance' as never }, 'set_log.target_type'],
        ]
        for (const [override, code] of bad) {
            const r = SetLogs.create({ ...log(), ...override })
            expect(!r.ok && r.error.code, code).toBe(code)
        }
    })
})

const start = () =>
    Session.start({
        id: asId('ses-1'),
        date: day('2026-12-14'),
        startedAt: 0,
        planId: asId('plan-1'),
    })

describe('Session', () => {
    it('records sets, finishes and takes post-workout answers', () => {
        let s = start().recordSet(log()).unwrap()
        s = s.recordSet(log({ setIndex: 1 })).unwrap()
        expect(s.setLogs).toHaveLength(2)
        expect(s.hasWork()).toBe(true)
        expect(s.durationMs()).toBeUndefined()
        s = s.finish(120_000, Rpe.of(7)).unwrap()
        expect(s.isFinished).toBe(true)
        expect(s.durationMs()).toBe(120_000)
        expect(s.rpe).toBe(7)
        s = s
            .withPainAfter(PainScore.of(2), 'green')
            .withMorningPain(PainScore.of(1), 'green')
            .withRpe(Rpe.of(8))
        expect([s.painAfter, s.painNextMorning, s.light, s.rpe]).toEqual([
            2,
            1,
            'green',
            8,
        ])
    })

    it('protects its invariants', () => {
        const s = start().recordSet(log()).unwrap()
        expect(s.recordSet(log()).ok).toBe(false)
        expect(s.recordSet(log({ sessionId: asId('other') })).ok).toBe(false)
        expect(s.finish(-1).ok).toBe(false)
        const done = s.finish(10).unwrap()
        expect(done.finish(20).ok).toBe(false)
        expect(done.recordSet(log({ setIndex: 2 })).ok).toBe(false)
        expect(
            Session.start({
                id: asId('s'),
                date: day('2026-12-14'),
                startedAt: 0,
                minimal: true,
            }).minimal
        ).toBe(true)
        expect(start().hasWork()).toBe(false)
    })

    it('restores from storage', () => {
        const props = start().recordSet(log()).unwrap().toProps()
        expect(Session.restore(props).ok).toBe(true)
        expect(Session.restore({ ...props, endedAt: -5 }).ok).toBe(false)
        expect(Session.restore({ ...props, id: asId('other') }).ok).toBe(false)
        expect(Session.restore({ ...props, setLogs: [log(), log()] }).ok).toBe(
            false
        )
        expect(Session.restore({ ...props, light: 'blue' as never }).ok).toBe(
            false
        )
    })
})

describe('ReadinessChecks', () => {
    it('parses the three taps', () => {
        expect(
            ReadinessChecks.parse({ sleep: 1, fatigue: 3, pain: 4 }).unwrap()
        ).toEqual({ sleep: 1, fatigue: 3, pain: 4 })
        expect(
            ReadinessChecks.parse({ sleep: 0, fatigue: 1, pain: 0 }).ok
        ).toBe(false)
        expect(
            ReadinessChecks.parse({ sleep: 1, fatigue: 1, pain: 11 }).ok
        ).toBe(false)
    })
})

describe('UserProfile', () => {
    const base = {
        goal: 'fitness',
        availableDays: ['fri', 'mon', 'mon'],
        timeZone: 'Asia/Seoul',
    }

    it('creates with defaults', () => {
        const p = UserProfile.create(base).unwrap()
        expect(p.availableDays).toEqual(['mon', 'fri'])
        expect(p.weekStartsOn).toBe('mon')
        expect(p.locale).toBe('ko-KR')
        expect(p.voiceEnabled).toBe(true)
        expect(p.isAvailableOn('mon') && !p.isAvailableOn('tue')).toBe(true)
        expect(p.update({ voiceEnabled: false }).unwrap().voiceEnabled).toBe(
            false
        )
    })

    it('validates answers and requires the medical notice for rehab', () => {
        expect(UserProfile.create({ ...base, goal: 'bulk' }).ok).toBe(false)
        expect(UserProfile.create({ ...base, availableDays: [] }).ok).toBe(
            false
        )
        expect(
            UserProfile.create({ ...base, availableDays: ['someday'] }).ok
        ).toBe(false)
        expect(UserProfile.create({ ...base, equipment: ['rocket'] }).ok).toBe(
            false
        )
        expect(UserProfile.create({ ...base, soreAreas: ['elbow'] }).ok).toBe(
            false
        )
        expect(UserProfile.create({ ...base, timeZone: 'not a zone' }).ok).toBe(
            false
        )
        expect(
            UserProfile.create({
                ...base,
                timeZone: 'America/Argentina/Buenos_Aires',
            }).ok
        ).toBe(true)
        const rehab = UserProfile.create({ ...base, goal: 'rehab' })
        expect(!rehab.ok && rehab.error.code).toBe('profile.medical_notice')
        expect(
            UserProfile.create({
                ...base,
                goal: 'rehab',
                medicalNoticeAcceptedAt: 1,
            }).ok
        ).toBe(true)
    })
})

describe('ActionPlans', () => {
    it('creates implementation intentions', () => {
        const intention = ActionPlans.create({
            id: asId('ap-1'),
            weekday: 'tue',
            time: '19:30',
            place: ' 거실 ',
        }).unwrap()
        expect(intention.place).toBe('거실')
        expect(intention.time.toString()).toBe('19:30')
        expect(intention.enabled).toBe(true)
        expect(
            ActionPlans.create({
                id: asId('ap-1'),
                weekday: 'x',
                time: '19:30',
                place: '',
            }).ok
        ).toBe(false)
        expect(
            ActionPlans.create({
                id: asId('ap-1'),
                weekday: 'tue',
                time: '25:30',
                place: '',
            }).ok
        ).toBe(false)
        expect(
            ActionPlans.create({
                id: asId('ap-1'),
                weekday: 'tue',
                time: '19:30',
                place: 'x'.repeat(41),
            }).ok
        ).toBe(false)
    })
})
