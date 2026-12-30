import { describe, expect, it } from 'vitest'
import { DomainError, Result, asId } from '@yo/domain'
import { transact } from '../shared/transaction'
import { InMemoryRepositories, InMemoryUnitOfWork } from '../testing'
import {
    WorkoutJournals,
    type WorkoutJournal,
} from '../workout/workout-journal'

const journal: WorkoutJournal = {
    version: 1,
    sessionId: asId('ses.1'),
    prepareMs: 3000,
    items: [
        {
            exerciseId: asId('ex.plank'),
            setPieceId: asId('sp.1'),
            mode: 'timer',
            dose: {
                sets: 2,
                target: { type: 'time', seconds: 30 },
                restSec: 20,
            },
            adjustment: '컨디션',
        },
        {
            exerciseId: asId('ex.squat'),
            setPieceId: asId('sp.2'),
            mode: 'camera',
            dose: { sets: 1, target: { type: 'reps', reps: 8 }, restSec: 0 },
        },
    ],
    commands: [
        { type: 'start', at: 1 },
        {
            type: 'completeSet',
            at: 2,
            outcome: { achieved: 8, countedBy: 'camera' },
        },
        { type: 'pause', at: 3 },
        { type: 'resume', at: 4 },
        { type: 'skip', at: 5 },
        { type: 'end', at: 6 },
    ],
}

describe('WorkoutJournals', () => {
    it('round-trips through settings text', () => {
        const text = WorkoutJournals.serialize(journal)
        expect(WorkoutJournals.parse(text)).toEqual(journal)
        const appended = WorkoutJournals.append(journal, {
            type: 'pause',
            at: 9,
        })
        expect(appended.commands).toHaveLength(7)
        expect(journal.commands).toHaveLength(6)
    })

    it('treats anything damaged as no journal', () => {
        const bad = (patch: Record<string, unknown>) =>
            WorkoutJournals.parse(JSON.stringify({ ...journal, ...patch }))
        expect(WorkoutJournals.parse(undefined)).toBeUndefined()
        expect(WorkoutJournals.parse('{')).toBeUndefined()
        expect(WorkoutJournals.parse('[]')).toBeUndefined()
        expect(bad({ version: 2 })).toBeUndefined()
        expect(bad({ sessionId: 3 })).toBeUndefined()
        expect(bad({ prepareMs: 'x' })).toBeUndefined()
        expect(bad({ items: {} })).toBeUndefined()
        expect(
            bad({ items: [{ ...journal.items[0], mode: 'x' }] })
        ).toBeUndefined()
        expect(
            bad({
                items: [
                    {
                        ...journal.items[0],
                        dose: { sets: 1, restSec: 0, target: { type: 'reps' } },
                    },
                ],
            })
        ).toBeUndefined()
        expect(
            bad({ items: [{ ...journal.items[0], dose: null }] })
        ).toBeUndefined()
        expect(
            bad({ items: [{ ...journal.items[0], adjustment: 3 }] })
        ).toBeUndefined()
        expect(bad({ commands: [{ type: 'fly', at: 1 }] })).toBeUndefined()
        expect(bad({ commands: [{ type: 'start' }] })).toBeUndefined()
        expect(
            bad({
                commands: [
                    {
                        type: 'completeSet',
                        at: 1,
                        outcome: { achieved: 1, countedBy: 'timer' },
                    },
                ],
            })
        ).toBeUndefined()
        expect(
            bad({ commands: [{ type: 'completeSet', at: 1 }] })
        ).toBeUndefined()
    })
})

describe('transact', () => {
    it('commits an Ok and rolls back an Err or an exception', async () => {
        const repos = new InMemoryRepositories()
        const uow = new InMemoryUnitOfWork(repos)
        const ok = await transact(uow, async (r) => {
            await r.settings.set('a', '1')
            return Result.ok('done')
        })
        expect(ok.unwrap()).toBe('done')
        const err = await transact(uow, async (r) => {
            await r.settings.set('b', '2')
            return Result.err(new DomainError('x.failed', 'no'))
        })
        expect(!err.ok && err.error.code).toBe('x.failed')
        await expect(
            transact(uow, async (r) => {
                await r.settings.set('c', '3')
                throw new Error('boom')
            })
        ).rejects.toThrow('boom')
        expect(await repos.settings.get('a')).toBe('1')
        expect(await repos.settings.get('b')).toBeUndefined()
        expect(await repos.settings.get('c')).toBeUndefined()
        expect(uow.commits).toBe(1)
        expect(uow.rollbacks).toBe(2)
    })
})
