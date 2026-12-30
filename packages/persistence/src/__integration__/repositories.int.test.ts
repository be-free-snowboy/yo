import { InvariantViolation, type Session } from '@yo/domain'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { PersistenceConflictError } from '../errors'
import type { NodeSqliteDatabase } from '../node'
import { createRepositories, type SqliteRepositories } from '../repositories'
import {
    actionPlan,
    bareSession,
    d,
    exerciseId,
    freshDb,
    fullSession,
    pieceId,
    plain,
    plan,
    planId,
    profile,
    repsGoal,
    sampleFrames,
    sessionId,
    setLog,
    stepUpExercise,
    template,
    templateId,
    timeGoal,
    timerExercise,
} from '../__tests__/fixtures'

let db: NodeSqliteDatabase
let repos: SqliteRepositories

beforeEach(async () => {
    db = await freshDb()
    repos = createRepositories(db)
})
afterEach(async () => {
    await db.close()
})

/** Saves the two fixture exercises and the step-up template (in a valid order). */
async function seedCatalog() {
    const plank = timerExercise()
    const stepUp = stepUpExercise()
    await repos.exercises.save(stepUp.withoutMotionTemplate())
    await repos.templates.save(template())
    await repos.exercises.save(stepUp)
    await repos.exercises.save(plank)
    return { plank, stepUp }
}

describe('ExerciseRepository', () => {
    it('round-trips every field, optional fields present and absent', async () => {
        const { plank, stepUp } = await seedCatalog()
        expect(plain(await repos.exercises.get(stepUp.id))).toEqual(
            plain(stepUp)
        )
        const loaded = await repos.exercises.get(plank.id)
        expect(plain(loaded)).toEqual(plain(plank))
        expect(loaded).not.toHaveProperty('motionTemplateId')
        expect(loaded).not.toHaveProperty('libraryKey')
        expect(loaded!.progression).not.toHaveProperty('easierVariantId')
        expect(loaded!.name).toBe('플랭크')
        expect(await repos.exercises.get(exerciseId('ex.none'))).toBe(undefined)
    })

    it('upserts by id and lists active exercises by name', async () => {
        const { plank, stepUp } = await seedCatalog()
        await repos.exercises.save(plank.rename('벽 플랭크').unwrap())
        const names = (await repos.exercises.list()).map((e) => e.name)
        expect(names).toEqual(['벽 플랭크', stepUp.name])
    })

    it('archives: hidden from list, still readable, not revived by save', async () => {
        const { plank } = await seedCatalog()
        await repos.exercises.archive(plank.id)
        await repos.exercises.archive(plank.id)
        await repos.exercises.archive(exerciseId('ex.unknown'))
        await repos.exercises.save(plank)
        expect((await repos.exercises.list()).map((e) => e.id)).toEqual([
            'ex.step-up',
        ])
        expect(await repos.exercises.get(plank.id)).toBeDefined()
        const status = await repos.exercises.allWithStatus()
        expect(status.map((s) => [s.exercise.id, s.archived])).toEqual([
            ['ex.plank', true],
            ['ex.step-up', false],
        ])
    })

    it('enforces invariant 3 in SQL: a motion exercise needs its stored template', async () => {
        await expect(repos.exercises.save(stepUpExercise())).rejects.toThrow(
            /FOREIGN KEY/
        )
        // Saved together in one unit of work, the deferred key is satisfied.
        await db.transaction(async (tx) => {
            const r = createRepositories(tx)
            await r.exercises.save(stepUpExercise())
            await r.templates.save(template())
        })
        expect(
            await repos.exercises.get(exerciseId('ex.step-up'))
        ).toBeDefined()
    })
})

describe('MotionTemplateRepository', () => {
    it('stores frames bit-exact as little-endian Float32', async () => {
        await seedCatalog()
        const loaded = await repos.templates.get(templateId('tpl.step-up.1'))
        expect(plain(loaded)).toEqual(plain(template()))
        expect(Object.is(loaded!.frames[0], -0)).toBe(true)
        const blob = await db.get<{ frames: Uint8Array }>(
            'SELECT frames FROM motion_templates'
        )
        const expected = new Uint8Array(4)
        new DataView(expected.buffer).setFloat32(0, sampleFrames()[3]!, true)
        expect([...blob!.frames.subarray(12, 16)]).toEqual([...expected])
    })

    it('keeps empty frames (starter templates)', async () => {
        await repos.exercises.save(timerExercise('ex.squat'))
        const starter = template(
            exerciseId('ex.squat'),
            'tpl.squat.1',
            1,
            new Float32Array(0)
        )
        await repos.templates.save(starter)
        const loaded = await repos.templates.get(starter.id)
        expect(loaded!.frameCount).toBe(0)
    })

    it('returns the highest version for an exercise', async () => {
        await seedCatalog()
        const v2 = template()
            .nextVersion({ id: templateId('tpl.step-up.2'), fps: 60 })
            .unwrap()
        await repos.templates.save(v2)
        await repos.templates.save(v2)
        expect(
            (await repos.templates.latestFor(exerciseId('ex.step-up')))!.id
        ).toBe('tpl.step-up.2')
        expect(
            await repos.templates.latestFor(exerciseId('ex.plank'))
        ).toBeUndefined()
        expect(await repos.templates.get(templateId('nope'))).toBeUndefined()
        expect((await repos.templates.all()).map((t) => t.version)).toEqual([
            1, 2,
        ])
    })

    it('rejects two templates with the same version for one exercise', async () => {
        await seedCatalog()
        await expect(
            repos.templates.save(
                template(exerciseId('ex.step-up'), 'tpl.other', 1)
            )
        ).rejects.toThrow(/UNIQUE/)
    })
})

describe('SetPieceRepository', () => {
    it('round-trips time and reps goals, with and without a reason', async () => {
        const { plank, stepUp } = await seedCatalog()
        const time = timeGoal(plank, 'sp.plank.1', '2026-03-01')
        const reps = repsGoal(stepUp, 'sp.step.1', '2026-03-01')
        await repos.setPieces.save(time)
        await repos.setPieces.save(reps)
        expect(plain(await repos.setPieces.get(time.id))).toEqual(plain(time))
        const loaded = await repos.setPieces.get(reps.id)
        expect(plain(loaded)).toEqual(plain(reps))
        expect(loaded!.reason).toBe('3세트 모두 여유 있게 달성')
        expect(await repos.setPieces.get(pieceId('sp.none'))).toBeUndefined()
    })

    it('keeps every version and answers currentAt across versions (invariant 4)', async () => {
        const { plank, stepUp } = await seedCatalog()
        const v1 = timeGoal(plank, 'sp.plank.1', '2026-03-01', 30)
        const v2 = v1
            .revise(
                pieceId('sp.plank.2'),
                { target: { type: 'time', seconds: 35 } },
                { validFrom: d('2026-03-08'), source: 'rule', reason: '+5초' },
                plank
            )
            .unwrap()
        // Same day as v2, saved later: supersedes v2.
        const v3 = v2
            .revise(
                pieceId('sp.plank.3'),
                { sets: 4 },
                { validFrom: d('2026-03-08'), source: 'user' },
                plank
            )
            .unwrap()
        const steps = repsGoal(stepUp, 'sp.step.1', '2026-03-05')
        for (const piece of [v1, v2, v3, steps])
            await repos.setPieces.save(piece)

        const history = await repos.setPieces.historyFor(plank.id)
        expect(history.all().map((p) => p.id)).toEqual([
            'sp.plank.1',
            'sp.plank.2',
            'sp.plank.3',
        ])
        expect(history.currentAt(d('2026-03-08'))!.id).toBe('sp.plank.3')

        const ids = async (date: string) =>
            (await repos.setPieces.currentAt(d(date))).map((p) => p.id)
        expect(await ids('2026-02-28')).toEqual([])
        expect(await ids('2026-03-01')).toEqual(['sp.plank.1'])
        expect(await ids('2026-03-07')).toEqual(['sp.plank.1', 'sp.step.1'])
        expect(await ids('2026-03-08')).toEqual(['sp.plank.3', 'sp.step.1'])
        expect(await ids('2030-01-01')).toEqual(['sp.plank.3', 'sp.step.1'])

        const empty = await repos.setPieces.historyFor(exerciseId('ex.none'))
        expect(empty.all()).toEqual([])
        expect((await repos.setPieces.all()).map((p) => p.id)).toEqual([
            'sp.plank.1',
            'sp.plank.2',
            'sp.plank.3',
            'sp.step.1',
        ])
    })

    it('never overwrites a version: identical re-save is a no-op, different content conflicts', async () => {
        const { plank } = await seedCatalog()
        const v1 = timeGoal(plank, 'sp.plank.1', '2026-03-01', 30)
        await repos.setPieces.save(v1)
        await repos.setPieces.save(v1)
        const changed = timeGoal(plank, 'sp.plank.1', '2026-03-01', 40)
        const error = await repos.setPieces.save(changed).catch((e) => e)
        expect(error).toBeInstanceOf(PersistenceConflictError)
        expect(error.code).toBe('persistence.set_piece_immutable')
        expect((await repos.setPieces.get(v1.id))!.amount).toBe(30)
        await expect(
            db.run('UPDATE set_pieces SET sets = 9 WHERE id = ?', [v1.id])
        ).rejects.toThrow(/immutable/)
    })

    it('requires the exercise to exist', async () => {
        const ghost = timerExercise('ex.ghost')
        await expect(
            repos.setPieces.save(timeGoal(ghost, 'sp.g', '2026-03-01'))
        ).rejects.toThrow(/FOREIGN KEY/)
    })
})

describe('WeekPlanRepository', () => {
    const p1 = pieceId('sp.plank.1')
    const p2 = pieceId('sp.step.1')

    it('round-trips days in order, rationale present and absent', async () => {
        const full = plan(
            'plan.w1',
            '2026-03-02',
            'active',
            { mon: [p2, p1], wed: [p1], sun: [p2] },
            '일관성 우선: 주 3일'
        )
        const bare = plan('plan.w2', '2026-03-09', 'proposed')
        await repos.plans.save(full)
        await repos.plans.save(bare)
        expect(plain(await repos.plans.get(full.id))).toEqual(plain(full))
        const loaded = await repos.plans.get(bare.id)
        expect(plain(loaded)).toEqual(plain(bare))
        expect(loaded).not.toHaveProperty('rationale')
        expect(await repos.plans.get(planId('none'))).toBeUndefined()
    })

    it('replaces items on re-save', async () => {
        const proposed = plan('plan.w1', '2026-03-02', 'proposed', {
            mon: [p1, p2],
        })
        await repos.plans.save(proposed)
        const edited = proposed.withDay('mon', [p2]).unwrap()
        await repos.plans.save(edited.activate().unwrap())
        const loaded = await repos.plans.get(proposed.id)
        expect(loaded!.days.mon).toEqual([p2])
        expect(loaded!.status).toBe('active')
    })

    it('finds the active plan on a date, the proposal for a week, and plans overlapping a range', async () => {
        await repos.plans.save(plan('plan.a', '2026-03-02', 'archived'))
        await repos.plans.save(plan('plan.b', '2026-03-09', 'active'))
        await repos.plans.save(plan('plan.c', '2026-03-16', 'proposed'))
        await repos.plans.save(plan('plan.d', '2026-03-23', 'active'))

        const activeOn = async (date: string) =>
            (await repos.plans.activeOn(d(date)))?.id
        expect(await activeOn('2026-03-08')).toBeUndefined()
        expect(await activeOn('2026-03-09')).toBe('plan.b')
        expect(await activeOn('2026-03-15')).toBe('plan.b')
        expect(await activeOn('2026-03-16')).toBeUndefined()
        expect(await activeOn('2026-03-29')).toBe('plan.d')

        expect((await repos.plans.proposedFor(d('2026-03-16')))!.id).toBe(
            'plan.c'
        )
        expect(await repos.plans.proposedFor(d('2026-03-09'))).toBeUndefined()

        const between = async (a: string, b: string) =>
            (await repos.plans.between(d(a), d(b))).map((p) => p.id)
        expect(await between('2026-03-08', '2026-03-16')).toEqual([
            'plan.a',
            'plan.b',
            'plan.c',
        ])
        expect(await between('2026-03-10', '2026-03-10')).toEqual(['plan.b'])
        expect(await between('2026-04-01', '2026-04-30')).toEqual([])
        expect(await between('2026-03-16', '2026-03-10')).toEqual([])
        const confirmedFrom = async (date: string) =>
            (await repos.plans.confirmedFrom(d(date))).map((p) => p.id)
        expect(await confirmedFrom('2026-03-08')).toEqual([
            'plan.a',
            'plan.b',
            'plan.d',
        ])
        expect(await confirmedFrom('2026-03-16')).toEqual(['plan.d'])
        expect((await repos.plans.all()).length).toBe(4)
    })

    it('allows one active and one proposed plan per week', async () => {
        await repos.plans.save(plan('plan.a', '2026-03-02', 'active'))
        await repos.plans.save(plan('plan.p', '2026-03-02', 'proposed'))
        await repos.plans.save(plan('plan.x', '2026-03-02', 'archived'))
        await repos.plans.save(plan('plan.y', '2026-03-02', 'archived'))
        for (const status of ['active', 'proposed'] as const) {
            const error = await repos.plans
                .save(plan('plan.z', '2026-03-02', status))
                .catch((e) => e)
            expect(error).toBeInstanceOf(PersistenceConflictError)
            expect(error.code).toBe(`persistence.plan_${status}_exists`)
        }
        // The partial unique index backs the check up in SQL.
        await expect(
            db.run(
                "UPDATE week_plans SET status = 'active' WHERE id = 'plan.x'"
            )
        ).rejects.toThrow(/UNIQUE/)
        // Re-saving the same plan is fine.
        await repos.plans.save(plan('plan.a', '2026-03-02', 'active'))
    })
})

describe('SessionRepository', () => {
    async function seedForSessions() {
        await seedCatalog()
        await repos.plans.save(plan('plan.w1', '2026-03-02', 'active'))
    }

    it('round-trips a full session with its set logs in order', async () => {
        await seedForSessions()
        const session = fullSession()
        await repos.sessions.save(session)
        const loaded = await repos.sessions.get(session.id)
        expect(plain(loaded)).toEqual(plain(session))
        expect(loaded!.setLogs.map((l) => l.countedBy)).toEqual([
            'camera',
            'manual',
            'timer',
        ])
    })

    it('round-trips a bare session with optional fields absent', async () => {
        await seedForSessions()
        const session = bareSession()
        await repos.sessions.save(session)
        const loaded = await repos.sessions.get(session.id)
        expect(plain(loaded)).toEqual(plain(session))
        for (const key of [
            'planId',
            'endedAt',
            'rpe',
            'readiness',
            'painAfter',
            'painNextMorning',
            'light',
        ])
            expect(loaded).not.toHaveProperty(key)
        expect(await repos.sessions.get(sessionId('none'))).toBeUndefined()
    })

    it('appends logs on re-save and finds the unfinished session', async () => {
        await seedForSessions()
        await repos.sessions.save(fullSession('ses.done', '2026-03-02'))
        let running: Session = bareSession('ses.run', '2026-03-04', 5_000)
        await repos.sessions.save(running)
        await repos.sessions.save(bareSession('ses.old', '2026-03-03', 4_000))
        for (const i of [0, 1]) {
            running = running
                .recordSet(
                    setLog(
                        running.id,
                        exerciseId('ex.plank'),
                        pieceId('sp.plank.1'),
                        i,
                        {
                            targetType: 'time',
                            countedBy: 'timer',
                            target: 30,
                            achieved: 30,
                        }
                    )
                )
                .unwrap()
            await repos.sessions.save(running)
        }
        const unfinished = await repos.sessions.unfinished()
        expect(unfinished!.id).toBe('ses.run')
        expect(unfinished!.setLogs).toHaveLength(2)

        await repos.sessions.save(running.finish(9_999).unwrap())
        expect((await repos.sessions.unfinished())!.id).toBe('ses.old')
    })

    it('lists sessions between two dates, oldest first', async () => {
        await seedForSessions()
        await repos.sessions.save(bareSession('ses.c', '2026-03-05', 3))
        await repos.sessions.save(bareSession('ses.a', '2026-03-01', 1))
        await repos.sessions.save(bareSession('ses.b2', '2026-03-03', 9))
        await repos.sessions.save(bareSession('ses.b1', '2026-03-03', 2))
        const ids = async (a: string, b: string) =>
            (await repos.sessions.between(d(a), d(b))).map((s) => s.id)
        expect(await ids('2026-03-01', '2026-03-05')).toEqual([
            'ses.a',
            'ses.b1',
            'ses.b2',
            'ses.c',
        ])
        expect(await ids('2026-03-02', '2026-03-04')).toEqual([
            'ses.b1',
            'ses.b2',
        ])
        expect(await ids('2026-03-06', '2026-03-31')).toEqual([])
        expect(await repos.sessions.unfinished()).toBeDefined()
    })

    it('enforces unique sets and foreign keys of set logs', async () => {
        await seedForSessions()
        const sid = sessionId('ses.x')
        const log = setLog(sid, exerciseId('ex.step-up'), pieceId('sp.s'), 0)
        // The domain rejects a set recorded twice before it can reach the table.
        const duplicated = (await import('@yo/domain')).Session.restore({
            ...bareSession('ses.x').toProps(),
            setLogs: [log, log],
        })
        expect(!duplicated.ok && duplicated.error.code).toBe(
            'session.duplicate_set'
        )
        expect(await repos.sessions.get(sid)).toBeUndefined()

        const ghost = bareSession('ses.y')
            .recordSet(
                setLog(
                    sessionId('ses.y'),
                    exerciseId('ex.ghost'),
                    pieceId('sp'),
                    0
                )
            )
            .unwrap()
        await expect(repos.sessions.save(ghost)).rejects.toThrow(/FOREIGN KEY/)
        await expect(
            repos.sessions.save(
                fullSession('ses.z', '2026-03-02', planId('nope'))
            )
        ).rejects.toThrow(/FOREIGN KEY/)
    })
})

describe('ProfileRepository', () => {
    it('stores a single profile and updates it in place', async () => {
        expect(await repos.profile.get()).toBeUndefined()
        const p = profile()
        await repos.profile.save(p)
        expect(plain(await repos.profile.get())).toEqual(plain(p))
        const minimal = p
            .update({ goal: 'fitness', voiceEnabled: true })
            .unwrap()
        const { medicalNoticeAcceptedAt: _drop, ...rest } = minimal.toProps()
        const without = (await import('@yo/domain')).UserProfile.create(
            rest
        ).unwrap()
        await repos.profile.save(without)
        const loaded = await repos.profile.get()
        expect(plain(loaded)).toEqual(plain(without))
        expect(loaded).not.toHaveProperty('medicalNoticeAcceptedAt')
        expect(
            (await db.get<{ c: number }>('SELECT COUNT(*) AS c FROM profile'))!
                .c
        ).toBe(1)
    })
})

describe('ActionPlanRepository', () => {
    it('lists in week order then time, upserts and deletes', async () => {
        const a = actionPlan('ap.1', 'fri', '07:30', '거실 매트')
        const b = actionPlan('ap.2', 'mon', '21:00')
        const c = actionPlan('ap.3', 'mon', '06:05', '')
        for (const p of [a, b, c]) await repos.actionPlans.save(p)
        expect((await repos.actionPlans.list()).map((p) => p.id)).toEqual([
            'ap.3',
            'ap.2',
            'ap.1',
        ])
        const loaded = (await repos.actionPlans.list())[2]!
        expect(plain(loaded)).toEqual(plain(a))
        await repos.actionPlans.save({ ...b, enabled: false })
        await repos.actionPlans.delete(c.id)
        const after = await repos.actionPlans.list()
        expect(after.map((p) => [p.id, p.enabled])).toEqual([
            ['ap.2', false],
            ['ap.1', true],
        ])
    })

    it('orders equal weekday and time by id', async () => {
        await repos.actionPlans.save(actionPlan('ap.b', 'tue', '08:00'))
        await repos.actionPlans.save(actionPlan('ap.a', 'tue', '08:00'))
        await repos.actionPlans.save(actionPlan('ap.c', 'tue', '08:00'))
        expect((await repos.actionPlans.list()).map((p) => p.id)).toEqual([
            'ap.a',
            'ap.b',
            'ap.c',
        ])
    })
})

describe('SettingsStore', () => {
    it('gets, sets, overwrites and deletes', async () => {
        expect(await repos.settings.get('ai.provider')).toBeUndefined()
        await repos.settings.set('ai.provider', 'anthropic')
        await repos.settings.set('ai.provider', 'openrouter')
        await repos.settings.set('policy.json', '{"deload":3}')
        expect(await repos.settings.get('ai.provider')).toBe('openrouter')
        await repos.settings.delete('ai.provider')
        await repos.settings.delete('ai.provider')
        expect(await repos.settings.get('ai.provider')).toBeUndefined()
        expect(await repos.settings.entries()).toEqual([
            { key: 'policy.json', value: '{"deload":3}' },
        ])
    })

    it('refuses credential-like keys (invariant 1)', async () => {
        for (const key of ['secret.openai', 'ai.apiKey', 'oauth_token'])
            await expect(
                repos.settings.set(key, 'sk-…')
            ).rejects.toBeInstanceOf(InvariantViolation)
        expect(await repos.settings.entries()).toEqual([])
    })
})
