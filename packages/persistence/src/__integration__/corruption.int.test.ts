import { DomainError, ValidationError } from '@yo/domain'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { PersistenceCorruptionError } from '../errors'
import type { NodeSqliteDatabase } from '../node'
import { createRepositories, type SqliteRepositories } from '../repositories'
import {
    d,
    exerciseId,
    freshDb,
    pieceId,
    planId,
    sessionId,
    timerExercise,
} from '../__tests__/fixtures'

let db: NodeSqliteDatabase
let repos: SqliteRepositories

beforeEach(async () => {
    db = await freshDb()
    repos = createRepositories(db)
    // Simulate damage that slipped past the schema (older builds, disk errors, …).
    await db.exec('PRAGMA ignore_check_constraints = ON')
    await db.exec('PRAGMA foreign_keys = OFF')
})
afterEach(async () => {
    await db.close()
})

async function corruption(
    promise: Promise<unknown>
): Promise<PersistenceCorruptionError> {
    const error = await promise.then(
        () => {
            throw new Error('expected a corruption error')
        },
        (e: unknown) => e
    )
    expect(error).toBeInstanceOf(PersistenceCorruptionError)
    expect(error).toBeInstanceOf(DomainError)
    expect((error as DomainError).code).toBe('persistence.corrupt')
    return error as PersistenceCorruptionError
}

const EXERCISE_SQL = `INSERT INTO exercises
    (id, name, icon, kind, modality, muscles, equipment, loads, progression, motion_template_id, library_key, archived)
    VALUES (?, '이름', 'icon', ?, 'strength', ?, '[]', '[]', '{"repFloor":8,"repCap":15,"timeCapSec":60,"maxSets":5}', NULL, NULL, ?)`

describe('corrupt rows surface as PersistenceCorruptionError', () => {
    it('exercise: invalid JSON column', async () => {
        await db.run(EXERCISE_SQL, ['ex.a', 'timer', '{oops', 0])
        const error = await corruption(repos.exercises.get(exerciseId('ex.a')))
        expect(error).toMatchObject({ table: 'exercises', rowId: 'ex.a' })
        expect(error.message).toMatch(/muscles is not valid JSON/)
    })

    it('exercise: wrong shape and unknown enum value', async () => {
        await db.run(EXERCISE_SQL, ['ex.a', 'timer', '{"group":"quads"}', 0])
        await db.run(EXERCISE_SQL, [
            'ex.b',
            'robot',
            '[{"group":"quads","weight":1}]',
            0,
        ])
        expect(
            (await corruption(repos.exercises.get(exerciseId('ex.a')))).message
        ).toMatch(/\$\.muscles expected array/)
        expect(
            (await corruption(repos.exercises.get(exerciseId('ex.b')))).message
        ).toMatch(/\$\.kind expected one of/)
    })

    it('exercise: domain invariant broken, with the validation error as cause', async () => {
        await db.run(EXERCISE_SQL, [
            'ex.a',
            'timer',
            '[{"group":"wings","weight":1}]',
            0,
        ])
        const error = await corruption(repos.exercises.list())
        expect(error.cause).toBeInstanceOf(ValidationError)
        expect(error.details).toMatchObject({ causeCode: 'muscle.group' })
    })

    it('exercise: archived flag out of range', async () => {
        await db.run(EXERCISE_SQL, [
            'ex.a',
            'timer',
            '[{"group":"quads","weight":1}]',
            2,
        ])
        expect(
            (await corruption(repos.exercises.allWithStatus())).message
        ).toMatch(/archived/)
    })

    it('motion template: frames that are not whole floats or whole frames', async () => {
        const insert = `INSERT INTO motion_templates VALUES (?, 'ex.a', ?, 'side', 30, ?, '{"kind":"angle","joints":[23,25,27],"side":"avg"}', 0.2, 0.8, 'high', 300, 3000, 1)`
        await db.run(insert, ['t.1', 1, new Uint8Array(6)])
        await db.run(insert, ['t.2', 2, new Uint8Array(8)])
        const get = (id: string) =>
            repos.templates.get(id as Parameters<typeof repos.templates.get>[0])
        expect((await corruption(get('t.1'))).message).toMatch(
            /not a multiple of 4/
        )
        expect((await corruption(get('t.2'))).details).toMatchObject({
            causeCode: 'template.frames',
        })
    })

    it('set piece: missing exercise and impossible date are corrupt; historical reps on a now-timer exercise load (M6)', async () => {
        await repos.exercises.save(timerExercise('ex.a'))
        const insert = `INSERT INTO set_pieces VALUES (?, ?, ?, ?, 3, ?, 10, 30, ?, 'user', NULL)`
        await db.run(insert, [
            'sp.1',
            1,
            null,
            'ex.ghost',
            'time',
            '2026-03-01',
        ])
        await db.run(insert, ['sp.2', 1, null, 'ex.a', 'reps', '2026-03-01'])
        await db.run(insert, ['sp.3', 2, 'sp.2', 'ex.a', 'time', '2026-04-31'])
        expect(
            (await corruption(repos.setPieces.get(pieceId('sp.1')))).message
        ).toMatch(/exercise does not exist/)
        const historical = await repos.setPieces.get(pieceId('sp.2'))
        expect(historical?.target).toEqual({ type: 'reps', reps: 10 })
        expect(
            historical?.isCompatibleWith(
                (await repos.exercises.get(exerciseId('ex.a')))!
            )
        ).toBe(false)
        await db.run('DELETE FROM set_pieces WHERE id = ?', ['sp.1'])

        expect(
            (await corruption(repos.setPieces.currentAt(d('2026-12-31'))))
                .details
        ).toMatchObject({ causeCode: 'date.invalid' })
    })

    it('week plan: bad weekday in an item and bad status', async () => {
        await db.run(
            "INSERT INTO week_plans VALUES ('p.1', '2026-03-02', 'active', NULL)"
        )
        await db.run(
            "INSERT INTO week_plan_items VALUES ('p.1', 'someday', 0, 'sp.1')"
        )
        await db.run(
            "INSERT INTO week_plans VALUES ('p.2', '2026-03-09', 'paused', NULL)"
        )
        expect(
            (await corruption(repos.plans.get(planId('p.1')))).message
        ).toMatch(/invalid weekday someday/)
        expect(
            (await corruption(repos.plans.get(planId('p.2')))).message
        ).toMatch(/\$\.status/)
    })

    it('session: score out of range and invalid set log', async () => {
        await db.run(
            "INSERT INTO sessions (id, date, started_at, rpe, minimal) VALUES ('s.1', '2026-03-02', 1, 11, 0)"
        )
        await db.run(
            "INSERT INTO sessions (id, date, started_at, minimal) VALUES ('s.2', '2026-03-02', 1, 0)"
        )
        await db.run(
            "INSERT INTO set_logs VALUES ('s.2', 'sp', 0, 0, 'ex', 5, 10, 'time', 'camera', 0, NULL, NULL, 1, 2, 0)"
        )
        expect(
            (await corruption(repos.sessions.get(sessionId('s.1')))).details
        ).toMatchObject({ causeCode: 'rpe.out_of_range' })
        expect(
            (
                await corruption(
                    repos.sessions.between(d('2026-03-02'), d('2026-03-02'))
                )
            ).details
        ).toMatchObject({ causeCode: 'rpe.out_of_range' })
        await db.run("DELETE FROM sessions WHERE id = 's.1'")
        expect(
            (await corruption(repos.sessions.unfinished())).details
        ).toMatchObject({ causeCode: 'set_log.counted_by' })
    })

    it('profile and action plan: values the domain rejects', async () => {
        await db.run(
            `INSERT INTO profile VALUES (1, 'fitness', '["mon"]', '[]', '[]', 'someday', 'ko-KR', 'Asia/Seoul', 1, NULL)`
        )
        await db.run(
            "INSERT INTO action_plans VALUES ('ap.1', 'mon', '25:00', '거실', 1)"
        )
        expect((await corruption(repos.profile.get())).table).toBe('profile')
        expect(
            (await corruption(repos.actionPlans.list())).details
        ).toMatchObject({ table: 'action_plans', causeCode: 'time.invalid' })
    })
})
