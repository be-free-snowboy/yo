import { describe, expect, it } from 'vitest'
import { SetPiece, asId } from '@yo/domain'
import {
    ProgramItems,
    WorkoutProgram,
    WorkoutRunner,
    type RunnerEvent,
} from '../index'
import { day, exercise, motion, program, repsItem, timeItem } from './fixtures'

const types = (events: readonly RunnerEvent[]) =>
    events.map((e) => (e.type === 'phase' ? `phase:${e.phase.kind}` : e.type))

describe('WorkoutProgram', () => {
    it('validates modes against goals and exercises', () => {
        const plank = timeItem('plank', 30)
        const step = repsItem('step-up', 10)
        expect(WorkoutProgram.create([]).ok).toBe(false)
        expect(WorkoutProgram.create([{ ...plank, mode: 'camera' }]).ok).toBe(
            false
        )
        expect(WorkoutProgram.create([{ ...step, mode: 'timer' }]).ok).toBe(
            false
        )
        expect(WorkoutProgram.create([{ ...step, mode: 'manual' }]).ok).toBe(
            true
        )
        const detached = {
            ...step,
            exercise: step.exercise.withoutMotionTemplate(),
        }
        expect(WorkoutProgram.create([detached]).ok).toBe(false)
        expect(
            WorkoutProgram.create([
                {
                    ...step,
                    dose: {
                        ...step.dose,
                        target: { type: 'time', seconds: 30 },
                    },
                },
            ]).ok
        ).toBe(false)
        expect(
            WorkoutProgram.create([
                { ...step, dose: { ...step.dose, sets: 0 } },
            ]).ok
        ).toBe(false)
        const p = program(plank, step)
        expect(p.totalSets).toBe(4)
        expect(p.estimatedWorkSeconds()).toBe(2 * 30 + 2 * 10 * 2.5)
        expect(p.estimatedTotalSeconds()).toBe(110 + 30 * 3)
        expect(p.item(5)).toBeUndefined()
    })

    it('picks the counting mode from goal, template and camera availability', () => {
        const step = repsItem('step-up', 10)
        expect(WorkoutProgram.modeFor(step.setPiece, step.exercise, true)).toBe(
            'camera'
        )
        expect(
            WorkoutProgram.modeFor(step.setPiece, step.exercise, false)
        ).toBe('manual')
        const plank = timeItem('plank', 30)
        expect(
            WorkoutProgram.modeFor(plank.setPiece, plank.exercise, true)
        ).toBe('timer')
    })
})

describe('WorkoutRunner. timer flow', () => {
    it('prepare 3 s → work → rest → work → … → finished, all from timestamps', () => {
        const runner = new WorkoutRunner(
            program(
                timeItem('plank', 40, 2, 30),
                timeItem('bird-dog', 20, 1, 15)
            )
        )
        expect(types(runner.start(0).unwrap())).toEqual(['phase:prepare'])
        expect(runner.advance(2999)).toEqual([])
        expect(types(runner.advance(3000))).toEqual(['phase:work'])
        expect(runner.snapshot(23_000)).toMatchObject({
            phase: 'work',
            setNumber: 1,
            setsInItem: 2,
            remainingMs: 20_000,
            progress: 0.5,
            mode: 'timer',
        })
        const first = runner.advance(43_000)
        expect(types(first)).toEqual(['setCompleted', 'phase:rest'])
        const completed = first[0] as Extract<
            RunnerEvent,
            { type: 'setCompleted' }
        >
        expect(completed.set).toMatchObject({
            achieved: 40,
            target: 40,
            targetType: 'time',
            countedBy: 'timer',
            startedAt: 3000,
            endedAt: 43_000,
        })
        expect(types(runner.advance(73_000))).toEqual(['phase:work'])
        expect(types(runner.advance(113_000))).toEqual([
            'setCompleted',
            'phase:rest',
        ])
        // Rest after a set uses that item's own rest (30 s), then the next item starts.
        expect(runner.advance(128_000)).toEqual([])
        expect(types(runner.advance(143_000))).toEqual(['phase:work'])
        const end = runner.advance(163_000)
        expect(types(end)).toEqual([
            'setCompleted',
            'phase:finished',
            'finished',
        ])
        expect(end.at(-1)).toMatchObject({
            reason: 'completed',
            completedSets: 3,
            metSets: 3,
            plannedSets: 3,
        })
        expect(runner.snapshot(170_000)).toMatchObject({
            phase: 'finished',
            completedSets: 3,
        })
    })

    it('catches up whole sets that elapsed while the app was suspended (invariant 6)', () => {
        const runner = new WorkoutRunner(program(timeItem('plank', 30, 3, 20)))
        runner.start(0)
        const events = runner.advance(10 * 60_000)
        expect(events.filter((e) => e.type === 'setCompleted')).toHaveLength(3)
        expect(runner.phase.kind).toBe('finished')
        expect(runner.completedSets.map((s) => s.endedAt)).toEqual([
            33_000, 83_000, 133_000,
        ])
    })

    it('pauses and resumes with deadlines shifted, and skips', () => {
        const runner = new WorkoutRunner(program(timeItem('plank', 40, 2, 30)))
        runner.start(0)
        runner.advance(3000)
        expect(types(runner.pause(13_000).unwrap())).toEqual(['paused'])
        expect(runner.advance(100_000)).toEqual([])
        expect(runner.snapshot(100_000)).toMatchObject({
            phase: 'paused',
            remainingMs: 30_000,
        })
        const resumed = runner.resume(60_000).unwrap()
        expect(types(resumed)).toEqual(['resumed', 'phase:work'])
        expect(runner.phase).toMatchObject({ kind: 'work', endsAt: 90_000 })
        expect(runner.pause(70_000).ok).toBe(true)
        expect(runner.pause(71_000).ok).toBe(false)
        runner.resume(70_000)
        // Skip ends the timed set early with the elapsed seconds.
        const skipped = runner.skip(80_000).unwrap()
        expect(
            (skipped[0] as Extract<RunnerEvent, { type: 'setCompleted' }>).set
                .achieved
        ).toBe(30)
        expect(runner.phase.kind).toBe('rest')
        expect(types(runner.skip(81_000).unwrap())).toEqual(['phase:work'])
        expect(runner.resume(82_000).ok).toBe(false)
    })

    it('skips the prepare countdown and resumes a paused rest/prepare', () => {
        const runner = new WorkoutRunner(
            program(timeItem('plank', 40, 2, 30)),
            { prepareMs: 5000 }
        )
        runner.start(0)
        runner.pause(1000)
        runner.resume(3000)
        expect(runner.phase).toMatchObject({ kind: 'prepare', endsAt: 7000 })
        expect(types(runner.skip(4000).unwrap())).toEqual(['phase:work'])
        runner.advance(44_000)
        runner.pause(50_000)
        runner.resume(60_000)
        expect(runner.phase).toMatchObject({ kind: 'rest', endsAt: 84_000 })
    })
})

describe('WorkoutRunner. camera and manual sets', () => {
    it('camera sets start immediately and end with the counted outcome', () => {
        const runner = new WorkoutRunner(
            program(repsItem('step-up', 15, 2, 45), timeItem('plank', 30, 1))
        )
        expect(types(runner.start(0).unwrap())).toEqual(['phase:work'])
        expect(runner.advance(999_999)).toEqual([])
        expect(runner.skip(1000).ok).toBe(false)
        const done = runner
            .completeSet(
                {
                    achieved: 15,
                    countedBy: 'camera',
                    corrections: 1,
                    range: 0.38,
                    avgHz: 24,
                    startedAt: 4000,
                },
                60_000
            )
            .unwrap()
        expect(
            (done[0] as Extract<RunnerEvent, { type: 'setCompleted' }>).set
        ).toMatchObject({
            achieved: 15,
            target: 15,
            targetType: 'reps',
            countedBy: 'camera',
            corrections: 1,
            range: 0.38,
            avgHz: 24,
            startedAt: 4000,
            endedAt: 60_000,
        })
        expect(runner.phase).toMatchObject({ kind: 'rest', endsAt: 105_000 })
        expect(
            runner.completeSet({ achieved: 1, countedBy: 'camera' }, 61_000).ok
        ).toBe(false)
        runner.advance(105_000)
        expect(
            runner.completeSet({ achieved: -1, countedBy: 'manual' }, 106_000)
                .ok
        ).toBe(false)
        expect(
            runner.completeSet({ achieved: 1.5, countedBy: 'manual' }, 106_000)
                .ok
        ).toBe(false)
        runner.completeSet({ achieved: 12, countedBy: 'manual' }, 150_000)
        // Rest before the plank, then no prepare (only the first set gets one).
        expect(types(runner.advance(195_000))).toEqual(['phase:work'])
        expect(
            runner.completeSet({ achieved: 30, countedBy: 'manual' }, 196_000)
                .ok
        ).toBe(false)
        const end = runner.advance(225_000)
        expect(end.at(-1)).toMatchObject({
            type: 'finished',
            metSets: 2,
            completedSets: 3,
        })
    })

    it('zero rest goes straight to the next set; the first manual set gets a prepare', () => {
        const runner = new WorkoutRunner(
            program(repsItem('squat', 10, 2, 0, 'manual'))
        )
        expect(types(runner.start(0).unwrap())).toEqual(['phase:prepare'])
        runner.advance(3000)
        expect(
            types(
                runner
                    .completeSet({ achieved: 10, countedBy: 'manual' }, 30_000)
                    .unwrap()
            )
        ).toEqual(['setCompleted', 'phase:work'])
        expect(runner.snapshot(31_000)).toMatchObject({
            setNumber: 2,
            mode: 'manual',
        })
    })

    it('ends early, keeping completed sets; rejects invalid transitions', () => {
        const runner = new WorkoutRunner(program(repsItem('squat', 10, 3)))
        expect(runner.end(0).ok).toBe(false)
        expect(runner.pause(0).ok).toBe(false)
        expect(runner.snapshot(0)).toMatchObject({
            phase: 'idle',
            plannedSets: 3,
        })
        runner.start(0)
        expect(runner.start(1).ok).toBe(false)
        runner.completeSet({ achieved: 10, countedBy: 'camera' }, 20_000)
        const end = runner.end(25_000).unwrap()
        expect(end.at(-1)).toMatchObject({
            type: 'finished',
            reason: 'ended',
            completedSets: 1,
            plannedSets: 3,
        })
        expect(runner.end(26_000).ok).toBe(false)
    })

    it("uses today's dose, not the goal, for targets and sets", () => {
        const base = repsItem('squat', 10, 3)
        const runner = new WorkoutRunner(
            program({
                ...base,
                dose: {
                    sets: 1,
                    target: { type: 'reps', reps: 6 },
                    restSec: 15,
                },
            })
        )
        runner.start(0)
        const done = runner
            .completeSet({ achieved: 6, countedBy: 'camera' }, 10_000)
            .unwrap()
        expect(
            (done[0] as Extract<RunnerEvent, { type: 'setCompleted' }>).set
        ).toMatchObject({ target: 6, setPieceId: base.setPiece.id })
        expect(done.at(-1)).toMatchObject({ type: 'finished', plannedSets: 1 })
    })

    it('throws a RunnerError for an impossible cursor (programmer error)', () => {
        const ex = exercise('plank')
        const piece = SetPiece.forTime(asId('sp-x'), ex, 30, {
            sets: 1,
            restSec: 0,
            validFrom: day('2026-12-14'),
            source: 'user',
        }).unwrap()
        const p = WorkoutProgram.create([
            ProgramItems.of(ex, piece, 'timer'),
        ]).unwrap()
        const runner = new WorkoutRunner(p)
        expect(() =>
            (
                runner as unknown as {
                    itemAt: (c: { item: number; set: number }) => unknown
                }
            ).itemAt({ item: 3, set: 0 })
        ).toThrow(/No program item/)
        void motion
    })
})

describe('WorkoutRunner — commands after a suspension (trial #2, M1)', () => {
    const suspended = () => {
        const runner = new WorkoutRunner(program(timeItem('plank', 30, 3, 20)))
        runner.start(0)
        return runner
    }
    const logged = (runner: WorkoutRunner) =>
        runner.completedSets.map((s) => s.endedAt)

    it('end() first logs every set that elapsed', () => {
        const runner = suspended()
        const events = runner.end(600_000).unwrap()
        expect(logged(runner)).toEqual([33_000, 83_000, 133_000])
        expect(events.at(-1)).toMatchObject({
            type: 'finished',
            reason: 'completed',
            at: 133_000,
        })
        expect(runner.end(600_001).ok).toBe(false)
    })

    it('pause() and skip() never replay or restart elapsed sets', () => {
        const paused = suspended()
        const events = paused.pause(600_000).unwrap()
        expect(events.filter((e) => e.type === 'setCompleted')).toHaveLength(3)
        expect(paused.phase.kind).toBe('finished')
        expect(paused.resume(700_000).ok).toBe(false)

        const skipped = suspended()
        skipped.advance(40_000) // in the first rest
        const evts = skipped.skip(70_000).unwrap()
        // The rest ended at 53 s; set 2 ran 53–83 s; at 70 s set 2 is in progress, so skip ends it early.
        expect(
            evts
                .filter((e) => e.type === 'setCompleted')
                .map(
                    (e) =>
                        (e as Extract<RunnerEvent, { type: 'setCompleted' }>)
                            .set
                )
        ).toMatchObject([{ startedAt: 53_000, endedAt: 70_000, achieved: 17 }])
    })

    it('a refused command keeps caught-up events for the next call', () => {
        const runner = new WorkoutRunner(
            program(timeItem('plank', 30, 2, 20), repsItem('squat', 10, 1))
        )
        runner.start(0)
        // Camera set began at 83 s after the timed sets; completeSet on it is fine, a timer-only skip is not.
        const refused = runner.completeSet(
            { achieved: 30, countedBy: 'manual' },
            50_000
        )
        expect(refused.ok).toBe(false)
        const next = runner.advance(50_000)
        expect(next.filter((e) => e.type === 'setCompleted')).toHaveLength(1)
        const done = runner
            .completeSet({ achieved: 10, countedBy: 'camera' }, 120_000)
            .unwrap()
        expect(done.filter((e) => e.type === 'setCompleted')).toHaveLength(2)
        expect(done.at(-1)).toMatchObject({
            type: 'finished',
            completedSets: 3,
        })
    })

    it('marks sets done at a lighter dose than the goal (M4)', () => {
        const base = repsItem('squat', 10, 1)
        const runner = new WorkoutRunner(
            program({
                ...base,
                dose: { ...base.dose, target: { type: 'reps', reps: 8 } },
            })
        )
        runner.start(0)
        runner.completeSet({ achieved: 8, countedBy: 'camera' }, 10_000)
        expect(runner.completedSets[0]).toMatchObject({
            target: 8,
            adjusted: true,
        })
    })
})

describe('trial #3, N7 — a pause never rewrites when a set began', () => {
    it('logs the real start; elapsed work, progress and cues exclude the pause', () => {
        const runner = new WorkoutRunner(program(timeItem('plank', 40, 1, 30)))
        runner.start(0)
        runner.advance(3000) // work starts at 3 s, ends at 43 s
        runner.pause(13_000) // 10 s of work done
        runner.resume(60_000) // 47 s paused
        expect(runner.phase).toMatchObject({
            kind: 'work',
            startedAt: 3000,
            endsAt: 90_000,
            pausedMs: 47_000,
        })
        // 20 s of work done, 20 s left: half way.
        expect(runner.snapshot(70_000)).toMatchObject({
            remainingMs: 20_000,
            progress: 0.5,
        })
        const done = runner.advance(90_000)
        const set = done.find(
            (e): e is Extract<RunnerEvent, { type: 'setCompleted' }> =>
                e.type === 'setCompleted'
        )?.set
        expect(set).toMatchObject({
            startedAt: 3000,
            endedAt: 90_000,
            achieved: 40,
        })
    })

    it('skipping after a pause credits only the seconds worked', () => {
        const runner = new WorkoutRunner(program(timeItem('plank', 40, 1, 30)))
        runner.start(0)
        runner.advance(3000)
        runner.pause(13_000)
        runner.resume(60_000)
        const skipped = runner.skip(65_000).unwrap()
        const set = (
            skipped[0] as Extract<RunnerEvent, { type: 'setCompleted' }>
        ).set
        expect(set.achieved).toBe(15)
        expect(set.startedAt).toBe(3000)
    })
})
