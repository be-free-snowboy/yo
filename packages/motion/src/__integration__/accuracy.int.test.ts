import { describe, expect, it } from 'vitest'
import { ExerciseLibrary } from '@yo/domain'
import {
    CameraSetTracker,
    RepCountingSession,
    type CountingSpec,
} from '../index'
import {
    CalfRaise,
    Squat,
    StepUp,
    SyntheticPoseStream,
    type Movement,
} from '../testing'

const library = new ExerciseLibrary()
const starter = (key: string): CountingSpec => library.get(key)!.starter!

function count(spec: CountingSpec, stream: SyntheticPoseStream): number {
    const session = new RepCountingSession(spec)
    for (const frame of stream.frames()) session.ingest(frame)
    return session.snapshot().count
}

/**
 * Spec week-1 gate: "스텝업 100회 기준 오차 5% 이하". Synthetic streams include landmark
 * noise, frame drops, timestamp jitter, tempo variation and brief occlusions.
 */
describe('counting accuracy on synthetic streams', () => {
    const cases: [string, string, Movement][] = [
        ['step-up', 'step-up', new StepUp()],
        ['squat', 'squat', new Squat()],
        ['calf raise', 'calf-raise', new CalfRaise()],
    ]

    for (const [label, key, movement] of cases) {
        it(`${label}: 100 reps within 5 % across seeds`, () => {
            for (const seed of [1, 2, 3]) {
                const stream = new SyntheticPoseStream(movement, { seed })
                    .still(1500)
                    .reps(100, 2000, { tempoJitter: 0.25 })
                    .still(1500)
                const counted = count(starter(key), stream)
                const error = Math.abs(counted - 100) / 100
                expect(
                    error,
                    `${label} seed ${seed}: counted ${counted}`
                ).toBeLessThanOrEqual(0.05)
            }
        })
    }

    it('handles slow cameras (12 fps) and heavy noise', () => {
        const stream = new SyntheticPoseStream(new StepUp(), {
            seed: 11,
            fps: 12,
            noise: 0.006,
            dropRate: 0.05,
        })
            .still(1500)
            .reps(50, 2400)
            .still(1000)
        expect(
            Math.abs(count(starter('step-up'), stream) - 50)
        ).toBeLessThanOrEqual(2)
    })

    it('does not count partial movements that never reach the far threshold', () => {
        const stream = new SyntheticPoseStream(new StepUp(), { seed: 5 })
            .still(1500)
            .partial(1500, 0.3)
            .partial(1500, 0.3)
            .reps(5, 2000)
            .still(1000)
        expect(count(starter('step-up'), stream)).toBe(5)
    })

    it('does not count while the user is out of frame and resumes after', () => {
        const stream = new SyntheticPoseStream(new Squat(), { seed: 9 })
            .still(1500)
            .reps(5, 2000)
            .absent(4000)
            .still(1500)
            .reps(5, 2000)
            .still(1000)
        expect(count(starter('squat'), stream)).toBe(10)
    })

    it('counts per-seed deterministically', () => {
        const a = count(
            starter('step-up'),
            new SyntheticPoseStream(new StepUp(), { seed: 3 })
                .still(1500)
                .reps(20)
                .still(1000)
        )
        const b = count(
            starter('step-up'),
            new SyntheticPoseStream(new StepUp(), { seed: 3 })
                .still(1500)
                .reps(20)
                .still(1000)
        )
        expect(a).toBe(b)
    })
})

describe('CameraSetTracker — a whole set without touching the screen', () => {
    it('ready pose → countdown → counted reps past the target → stops when the user rests', () => {
        const stream = new SyntheticPoseStream(new StepUp(), { seed: 21 })
            .still(6000)
            .reps(12, 2000)
            .still(3000)
        const tracker = new CameraSetTracker(starter('step-up'), 10)
        const types: string[] = []
        for (const frame of stream.frames())
            for (const e of tracker.ingest(frame)) types.push(e.type)
        const activity = types.filter(
            (t) => t !== 'status' && t !== 'rate' && t !== 'rep'
        )
        expect(activity).toEqual([
            'ready',
            'started',
            'targetReached',
            'stopped',
        ])
        expect(types.filter((t) => t === 'rep')).toHaveLength(12)
        expect(types.at(-1)).toBe('stopped')
        const result = tracker.result()
        expect(result).toMatchObject({
            achieved: 12,
            corrections: 0,
            countedBy: 'camera',
        })
        expect(result.avgHz).toBeGreaterThan(15)
        expect(result.range).toBeGreaterThan(0.3)
        expect(result.stoppedAt! - result.startedAt!).toBeGreaterThan(12 * 1500)
        expect(tracker.isStopped).toBe(true)
    })

    it('stops by itself when the user goes idle', () => {
        const stream = new SyntheticPoseStream(new Squat(), { seed: 22 })
            .still(6000)
            .reps(6, 2000)
            .still(9000)
        const tracker = new CameraSetTracker(starter('squat'), 15)
        const stops = []
        for (const frame of stream.frames())
            for (const e of tracker.ingest(frame))
                if (e.type === 'stopped') stops.push(e)
        expect(stops).toHaveLength(1)
        expect(stops[0]).toMatchObject({ reason: 'idle' })
        expect(tracker.result().achieved).toBe(6)
    })

    it('starts on the first rep when the user does not pause first', () => {
        const stream = new SyntheticPoseStream(new Squat(), { seed: 23 })
            .reps(5, 2000)
            .still(1000)
        const tracker = new CameraSetTracker(starter('squat'), undefined)
        const types: string[] = []
        for (const frame of stream.frames())
            for (const e of tracker.ingest(frame)) types.push(e.type)
        expect(types).toContain('started')
        // The very first excursion started mid-movement and is not counted.
        expect(tracker.count).toBeGreaterThanOrEqual(4)
    })

    it('falls back to tap counting when inference is too slow (10 Hz gate)', () => {
        const stream = new SyntheticPoseStream(new Squat(), {
            seed: 24,
            fps: 7,
        })
            .still(6000)
            .reps(5, 2500)
            .still(2000)
        const tracker = new CameraSetTracker(starter('squat'), undefined)
        const levels: string[] = []
        for (const frame of stream.frames())
            for (const e of tracker.ingest(frame))
                if (e.type === 'rate') levels.push(e.to)
        expect(levels).toEqual(['degraded', 'fallback'])
        expect(tracker.rateLevel).toBe('fallback')
        expect(tracker.result().countedBy).toBe('manual')
        expect(tracker.tick(1e9)).toEqual([])
    })

    it('manual +/− corrections change the count but leave the set running', () => {
        const tracker = new CameraSetTracker(starter('squat'), 2)
        expect(tracker.start(0).map((e) => e.type)).toEqual(['started'])
        expect(tracker.start(1)).toEqual([])
        expect(tracker.adjust(-1, 10)).toEqual([])
        expect(tracker.adjust(1, 20).map((e) => e.type)).toEqual(['adjusted'])
        expect(tracker.adjust(1, 30).map((e) => e.type)).toEqual(['adjusted'])
        expect(tracker.isActive).toBe(true)
        expect(tracker.stop(30).map((e) => e.type)).toEqual(['stopped'])
        expect(tracker.result()).toMatchObject({
            achieved: 2,
            corrections: 2,
            startedAt: 0,
            stoppedAt: 30,
        })
        expect(tracker.stop(40)).toEqual([])
        expect(tracker.trackingStatus).toBe('tracking')
    })

    it('can be stopped by hand', () => {
        const tracker = new CameraSetTracker(starter('step-up'), undefined)
        expect(tracker.isActive).toBe(false)
        expect(tracker.stop(5).map((e) => e.type)).toEqual(['stopped'])
        expect(
            tracker
                .ingest(
                    new SyntheticPoseStream(new StepUp())
                        .still(100)
                        .frames()[0]!
                )
                .every((e) => e.type === 'rate')
        ).toBe(true)
    })
})
