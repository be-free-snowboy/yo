import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { NodeSqliteDatabase } from '../node'
import { createRepositories, SqliteUnitOfWork } from '../repositories'
import {
    exerciseId,
    freshDb,
    plan,
    stepUpExercise,
    template,
    timeGoal,
    timerExercise,
} from '../__tests__/fixtures'

let db: NodeSqliteDatabase
beforeEach(async () => {
    db = await freshDb()
})
afterEach(async () => {
    await db.close()
})

describe('SqliteUnitOfWork', () => {
    it('commits every write of the work together', async () => {
        const uow = new SqliteUnitOfWork(db)
        const result = await uow.run(async (repos) => {
            const plank = timerExercise()
            await repos.exercises.save(plank)
            // Template and its motion exercise: satisfiable only atomically.
            await repos.exercises.save(stepUpExercise())
            await repos.templates.save(template())
            await repos.setPieces.save(timeGoal(plank, 'sp.1', '2026-03-01'))
            await repos.plans.save(plan('plan.1', '2026-03-02', 'active'))
            await repos.settings.set('ai.provider', 'anthropic')
            return 'done'
        })
        expect(result).toBe('done')
        const repos = createRepositories(db)
        expect(await repos.exercises.list()).toHaveLength(2)
        expect(await repos.settings.get('ai.provider')).toBe('anthropic')
    })

    it('writes nothing when the work fails half-way', async () => {
        const uow = new SqliteUnitOfWork(db)
        await expect(
            uow.run(async (repos) => {
                const plank = timerExercise()
                await repos.exercises.save(plank)
                await repos.setPieces.save(
                    timeGoal(plank, 'sp.1', '2026-03-01')
                )
                await repos.plans.save(plan('plan.1', '2026-03-02', 'active'))
                // Conflict: second active plan for the same week.
                await repos.plans.save(plan('plan.2', '2026-03-02', 'active'))
            })
        ).rejects.toThrow(/already has a active plan/)
        const repos = createRepositories(db)
        expect(
            await repos.exercises.get(exerciseId('ex.plank'))
        ).toBeUndefined()
        expect(await repos.plans.all()).toEqual([])
        expect(await repos.setPieces.all()).toEqual([])
    })

    it('rolls back on a deferred foreign key violated at commit', async () => {
        const uow = new SqliteUnitOfWork(db)
        await expect(
            uow.run(async (repos) => {
                await repos.exercises.save(timerExercise())
                await repos.exercises.save(stepUpExercise()) // template never saved
            })
        ).rejects.toThrow(/FOREIGN KEY/)
        expect(await createRepositories(db).exercises.list()).toEqual([])
    })
})
