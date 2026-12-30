import assert from 'node:assert/strict'
import { it } from 'vitest'
import {
    ProgramItems,
    WorkoutRunner,
    type RunnerEvent,
    type WorkoutProgram,
} from '../index'
import { program, repsItem, timeItem } from './fixtures'

const commands = {
    start: (r: WorkoutRunner, at: number) => r.start(at).unwrapOr([]),
    advance: (r: WorkoutRunner, at: number) => r.advance(at),
    skip: (r: WorkoutRunner, at: number) => r.skip(at).unwrapOr([]),
    pause: (r: WorkoutRunner, at: number) => r.pause(at).unwrapOr([]),
    resume: (r: WorkoutRunner, at: number) => r.resume(at).unwrapOr([]),
    end: (r: WorkoutRunner, at: number) => r.end(at).unwrapOr([]),
    manual: (r: WorkoutRunner, at: number) =>
        r.completeSet({ achieved: 1, countedBy: 'manual' }, at).unwrapOr([]),
    camera: (r: WorkoutRunner, at: number) =>
        r.completeSet({ achieved: 2, countedBy: 'camera' }, at).unwrapOr([]),
    invalid: (r: WorkoutRunner, at: number) =>
        r.completeSet({ achieved: -1, countedBy: 'manual' }, at).unwrapOr([]),
}

const commandNames = Object.keys(commands) as (keyof typeof commands)[]
// Before and at the first preparation deadline, then the work and rest deadlines
// for a five-second set started at that deadline.
const times = [0, 2999, 3000, 8000, 9000, 14_000]

interface Input {
    command: keyof typeof commands
    at: number
}

interface State {
    path: Input[]
    at: number
    deliveredSets: number
    deliveredFinish: boolean
}

function replay(workout: WorkoutProgram, path: readonly Input[]) {
    const runner = new WorkoutRunner(workout)
    for (const { command, at } of path) commands[command](runner, at)
    return runner
}

function stateKey(runner: WorkoutRunner, state: State) {
    // Include the runner's pending event queue as well as its public phase and sets.
    // Only the immutable program is shared by every node in this search.
    return JSON.stringify(
        [state.at, state.deliveredSets, state.deliveredFinish, runner],
        (key, value) => (key === 'program' ? undefined : value)
    )
}

function verifyEvents(
    runner: WorkoutRunner,
    state: State,
    events: readonly RunnerEvent[]
) {
    const sets = runner.completedSets
    for (const event of events) {
        if (event.type === 'setCompleted') {
            assert.ok(state.deliveredSets < sets.length)
            assert.deepEqual(event.set, sets[state.deliveredSets])
            assert.equal(event.at, event.set.endedAt)
            state.deliveredSets++
        }
        if (event.type === 'finished') {
            assert.equal(state.deliveredFinish, false)
            assert.equal(state.deliveredSets, sets.length)
            assert.equal(event.completedSets, sets.length)
            assert.equal(event.plannedSets, runner.program.totalSets)
            assert.equal(
                event.metSets,
                sets.filter((s) => s.achieved >= s.target).length
            )
            assert.deepEqual(runner.phase, {
                kind: 'finished',
                at: event.at,
                reason: event.reason,
            })
            state.deliveredFinish = true
        }
    }
}

const workouts = [
    ['timer', () => program(timeItem('plank', 5, 2, 1))],
    ['camera first', () => program(repsItem('step-up', 2, 2, 1))],
    [
        'mixed',
        () =>
            program(
                repsItem('squat', 2, 1, 1, 'manual'),
                timeItem('plank', 5, 1, 0),
                repsItem('step-up', 2, 1, 0)
            ),
    ],
] as const

it.for(workouts)(
    'checks all reachable workout states (%s)',
    { timeout: 60_000 },
    async ([name, create], context) => {
        const workout = create()
        const planned = workout.items.flatMap((item, itemIndex) =>
            Array.from({ length: item.dose.sets }, (_, set) => ({
                cursor: { item: itemIndex, set },
                exerciseId: item.exercise.id,
                setPieceId: item.setPiece.id,
                target: ProgramItems.amount(item),
                targetType: item.dose.target.type,
            }))
        )
        const initial = {
            path: [],
            at: 0,
            deliveredSets: 0,
            deliveredFinish: false,
        }
        const queue: State[] = [initial]
        const visited = new Set([stateKey(replay(workout, []), initial)])
        const phases = new Set<string>()
        let transitions = 0

        for (const from of queue) {
            const uninterrupted = replay(workout, from.path)
            const suspended = replay(workout, from.path)
            phases.add(suspended.phase.kind)
            // Catch-up through one long interval must match two shorter advances.
            const splitEvents = [
                ...uninterrupted.advance(from.at + 1),
                ...uninterrupted.advance(from.at + 20_000),
            ]
            const catchUpEvents = suspended.advance(from.at + 20_000)
            assert.deepEqual(
                catchUpEvents,
                splitEvents,
                JSON.stringify(from.path)
            )
            const settled = { ...from }
            verifyEvents(suspended, settled, catchUpEvents)
            assert.equal(settled.deliveredSets, suspended.completedSets.length)
            assert.equal(
                settled.deliveredFinish,
                suspended.phase.kind === 'finished'
            )
            assert.equal(
                stateKey(suspended, from),
                stateKey(uninterrupted, from)
            )

            for (const at of times) {
                if (at < from.at) continue
                for (const command of commandNames) {
                    const path = [...from.path, { command, at }]
                    const next = { ...from, path, at }
                    const runner = replay(workout, from.path)
                    const before = runner.completedSets.map((set) => ({
                        ...set,
                    }))
                    const phaseBefore = runner.phase
                    try {
                        verifyEvents(
                            runner,
                            next,
                            commands[command](runner, at)
                        )
                        const sets = runner.completedSets
                        assert.deepEqual(sets.slice(0, before.length), before)
                        assert.ok(sets.length <= planned.length)
                        sets.forEach((set, index) => {
                            const expected = planned[index]!
                            assert.deepEqual(set.cursor, expected.cursor)
                            assert.equal(set.exerciseId, expected.exerciseId)
                            assert.equal(set.setPieceId, expected.setPieceId)
                            assert.equal(set.target, expected.target)
                            assert.equal(set.targetType, expected.targetType)
                            assert.ok(
                                set.startedAt >= (sets[index - 1]?.endedAt ?? 0)
                            )
                            assert.ok(
                                set.startedAt <= set.endedAt &&
                                    set.endedAt <= at
                            )
                            assert.ok(
                                Number.isInteger(set.achieved) &&
                                    set.achieved >= 0
                            )
                            if (set.targetType === 'time') {
                                assert.equal(set.countedBy, 'timer')
                                assert.ok(set.achieved <= set.target)
                            }
                        })

                        if (phaseBefore.kind === 'finished') {
                            assert.deepEqual(runner.phase, phaseBefore)
                            assert.equal(sets.length, before.length)
                        }
                        const phase = runner.phase
                        if (
                            phase.kind === 'finished' &&
                            phase.reason === 'completed'
                        ) {
                            assert.equal(sets.length, planned.length)
                        }
                        if (
                            phase.kind !== 'idle' &&
                            phase.kind !== 'finished'
                        ) {
                            assert.deepEqual(
                                runner.snapshot(at).cursor,
                                planned[sets.length]?.cursor
                            )
                        }
                    } catch (cause) {
                        throw new Error(
                            `Workout trace: ${JSON.stringify(path)}`,
                            { cause }
                        )
                    }

                    transitions++
                    const key = stateKey(runner, next)
                    if (!visited.has(key)) {
                        visited.add(key)
                        queue.push(next)
                    }
                }
            }
        }

        assert.deepEqual(
            phases,
            new Set(
                name === 'camera first'
                    ? ['idle', 'work', 'rest', 'paused', 'finished']
                    : ['idle', 'prepare', 'work', 'rest', 'paused', 'finished']
            )
        )
        await context.annotate(
            `${visited.size} reachable states, ${transitions} transitions`
        )
    }
)
