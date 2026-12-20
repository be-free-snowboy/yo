import { seed, trained } from '@yo/application/testing'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { NodeSqliteDatabase } from '../../node'
import { openDatabase, sqliteApplication } from './harness'

let db: NodeSqliteDatabase
beforeEach(async () => {
    db = await openDatabase()
})
afterEach(async () => {
    await db.close()
})

describe('trial #4, E2 — a stale review never corrupts goal history (SQLite)', () => {
    it('edit during the review, then accept the old proposal: refused, nothing written', async () => {
        const t = sqliteApplication(db)
        const s = await seed(t.repos, [{ key: 'squat', sets: 2, reps: 10 }], {
            date: '2026-12-14',
            days: ['mon', 'wed', 'fri'],
        })
        await trained(
            t.repos,
            ['2026-12-14', '2026-12-16', '2026-12-18'],
            s.pieces,
            { rpe: 6, achieved: () => 12 }
        )
        t.clock.setLocal('2026-12-20', '20:00')
        const before = (await t.app.prepareReview.execute()).unwrap()
        ;(
            await t.app.editGoal.execute({
                exerciseId: s.exercises[0]!.id,
                target: { type: 'reps', reps: 9 },
                effectiveFrom: before.weekStart,
            })
        ).unwrap()
        const stale = await t.app.acceptReview.execute(before)
        expect(stale.ok ? 'accepted' : stale.error.code).toBe('review.stale')
        // The history is still readable, so today and the next review work.
        const history = await t.repos.setPieces.historyFor(s.exercises[0]!.id)
        expect(history.all().map((v) => [v.revision, v.amount])).toEqual([
            [1, 10],
            [2, 9],
        ])
        expect((await t.app.today.execute({ cameraAvailable: false })).ok).toBe(
            true
        )
        ;(
            await t.app.acceptReview.execute(
                (await t.app.prepareReview.execute()).unwrap()
            )
        ).unwrap()
    })
})
