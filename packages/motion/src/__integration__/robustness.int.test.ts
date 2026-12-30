import { describe, expect, it } from 'vitest'
import { ExerciseLibrary, type StarterMotion } from '@yo/domain'
import {
    CameraSetTracker,
    EnrollmentTrial,
    InferenceRateMonitor,
    MotionEnrollment,
    RepCountingSession,
    StarterCalibrator,
    TrialAdvisor,
    type PoseFrame,
    type TrackerEvent,
} from '../index'
import {
    BodyModel,
    Squat,
    StepUp,
    SyntheticPoseStream,
    bodyWithTorso,
} from '../testing'

/**
 * Reproductions from Chief Justice trial #1 (B1, B2, M2–M4, M7–M10). Each test is the
 * judge's scenario turned into a permanent regression test.
 */
const library = new ExerciseLibrary()
const starter = (key: string): StarterMotion => library.get(key)!.starter!

function runSet(
    spec: StarterMotion,
    frames: readonly PoseFrame[],
    target?: number,
    tracker = new CameraSetTracker(spec, target)
) {
    const events: TrackerEvent[] = []
    for (const frame of frames) events.push(...tracker.ingest(frame))
    return { tracker, events, result: tracker.result() }
}

describe('B1 — rest baseline cannot be poisoned', () => {
    it('user starts standing on the box, then steps down and trains', () => {
        const frames = new SyntheticPoseStream(new StepUp(), { seed: 51 })
            .holdTop(1000)
            .still(3000)
            .reps(20, 2000)
            .still(9000)
            .frames()
        const { result, events } = runSet(starter('step-up'), frames)
        expect(Math.abs(result.achieved - 20)).toBeLessThanOrEqual(1)
        expect(
            events.some((e) => e.type === 'stopped' && e.reason === 'idle')
        ).toBe(true)
    })

    it('user stands on the box and starts stepping without ever pausing on the floor', () => {
        const frames = new SyntheticPoseStream(new StepUp(), { seed: 52 })
            .holdTop(2000)
            .reps(20, 2000)
            .still(9000)
            .frames()
        const { result, events } = runSet(starter('step-up'), frames)
        expect(result.achieved).toBeGreaterThanOrEqual(18)
        expect(events.some((e) => e.type === 'baseline')).toBe(true)
        expect(events.some((e) => e.type === 'stopped')).toBe(true)
    })

    it('phone slips down between the ready pose and the first rep', () => {
        const frames = new SyntheticPoseStream(new StepUp(), { seed: 53 })
            .still(6000)
            .shiftCamera(0.05)
            .reps(20, 2000)
            .still(9000)
            .frames()
        const { result, events } = runSet(starter('step-up'), frames)
        expect(Math.abs(result.achieved - 20)).toBeLessThanOrEqual(1)
        expect(
            events.some((e) => e.type === 'baseline' && e.reason === 'healed')
        ).toBe(true)
    })

    it('phone is pushed up between the ready pose and the first rep (recovers within a few reps)', () => {
        const frames = new SyntheticPoseStream(new StepUp(), { seed: 54 })
            .still(6000)
            .shiftCamera(-0.05)
            .reps(20, 2000)
            .still(9000)
            .frames()
        const { result } = runSet(starter('step-up'), frames)
        expect(result.achieved).toBeGreaterThanOrEqual(17)
        expect(result.achieved).toBeLessThanOrEqual(20)
    })
})

describe('B2 — starter template + 5-rep trial works for any step and body', () => {
    const boxes = [0.1, 0.12, 0.15, 0.2, 0.25]
    const torsos = [0.45, 0.52, 0.58]

    for (const box of boxes) {
        for (const torso of torsos) {
            it(`box ${box * 100} cm, torso ${torso * 100} cm: trial → recalibrated template counts 100 reps within 5 %`, () => {
                const model = new BodyModel(bodyWithTorso(torso))
                const movement = new StepUp(box)
                const trial = new SyntheticPoseStream(movement, {
                    seed: 60,
                    model,
                })
                    .still(2000)
                    .reps(5, 2000)
                    .still(2000)
                    .frames()
                const calibrated = new StarterCalibrator()
                    .fromTrial(starter('step-up'), trial)
                    .unwrap()
                expect(
                    new EnrollmentTrial().evaluate(calibrated, trial).counted
                ).toBe(5)
                const session = new RepCountingSession(calibrated)
                for (const f of new SyntheticPoseStream(movement, {
                    seed: 61,
                    model,
                })
                    .still(1500)
                    .reps(100, 2000, { tempoJitter: 0.25 })
                    .still(1500)
                    .frames())
                    session.ingest(f)
                expect(
                    Math.abs(session.snapshot().count - 100),
                    `counted ${session.snapshot().count}`
                ).toBeLessThanOrEqual(5)
            })
        }
    }

    it('the conservative starter already counts 10–25 cm steps before any trial', () => {
        for (const box of boxes) {
            const session = new RepCountingSession(starter('step-up'))
            for (const f of new SyntheticPoseStream(new StepUp(box), {
                seed: 62,
            })
                .still(1500)
                .reps(30, 2000)
                .still(1500)
                .frames())
                session.ingest(f)
            expect(
                Math.abs(session.snapshot().count - 30),
                `box ${box}`
            ).toBeLessThanOrEqual(1)
        }
    })

    it('the trial advisor recalibrates a failing starter instead of demanding a recording', () => {
        const model = new BodyModel(bodyWithTorso(0.58))
        const trial = new SyntheticPoseStream(new StepUp(0.1), {
            seed: 63,
            model,
        })
            .still(2000)
            .reps(5, 2000)
            .still(2000)
            .frames()
        const tooHigh = {
            ...starter('step-up'),
            thresholds: { low: 0.12, high: 0.28 },
        }
        const result = new EnrollmentTrial().evaluate(tooHigh, trial)
        expect(result.matches).toBe(false)
        expect(
            new TrialAdvisor().advise(undefined, tooHigh, result, trial).kind
        ).toBe('recalibrated')
    })
})

describe('M2 — malformed frames cannot poison counting', () => {
    it('NaN / Infinity coordinates, visibility and aspect ratio are ignored', () => {
        const frames = new SyntheticPoseStream(new Squat(), { seed: 70 })
            .still(1500)
            .reps(10, 2000)
            .still(1000)
            .frames()
        const poisoned = frames.map((f, i) => {
            if (i === 5)
                return {
                    ...f,
                    landmarks: f.landmarks.map((p, j) =>
                        j === 23 ? { ...p, x: Number.NaN } : p
                    ),
                }
            if (i === 40)
                return {
                    ...f,
                    landmarks: f.landmarks.map((p, j) =>
                        j === 11 ? { ...p, visibility: Number.NaN } : p
                    ),
                }
            if (i === 60) return { ...f, aspectRatio: Number.POSITIVE_INFINITY }
            if (i === 80) return { ...f, timestampMs: Number.NaN }
            return f
        })
        const session = new RepCountingSession(starter('squat'))
        for (const f of poisoned) session.ingest(f)
        expect(session.snapshot().count).toBe(10)
    })
})

describe('M3 / M7 / M8 — the 10 Hz gate', () => {
    it('after fallback, camera counting freezes and taps count as reps, not corrections', () => {
        const frames = new SyntheticPoseStream(new Squat(), {
            seed: 71,
            fps: 7,
        })
            .still(6000)
            .reps(8, 2500)
            .still(2000)
            .frames()
        const { tracker, events } = runSet(starter('squat'), frames)
        expect(
            events
                .filter((e) => e.type === 'rate')
                .map((e) => (e as { to: string }).to)
        ).toEqual(['degraded', 'fallback'])
        expect(tracker.isTapCounting).toBe(true)
        const before = tracker.count
        const end = frames.at(-1)!.timestampMs
        for (let i = 1; i <= 3; i++) tracker.tap(end + i * 1000)
        const result = tracker.result()
        expect(result.achieved).toBe(before + 3)
        expect(result.corrections).toBe(0)
        expect(result.countedBy).toBe('manual')
    })

    it('a camera that never delivers a frame is detected by ticking', () => {
        const tracker = new CameraSetTracker(starter('squat'), 10)
        const levels: [number, string][] = []
        for (let t = 0; t <= 14_000; t += 500)
            for (const e of tracker.tick(t))
                if (e.type === 'rate') levels.push([t, e.to])
        // Opening the camera is given 12 s; one still silent then has failed.
        expect(levels).toEqual([[12_000, 'fallback']])
    })

    it('a shared monitor keeps the fallback verdict across the sets of a workout', () => {
        const monitor = new InferenceRateMonitor()
        for (let t = 0; t <= 14_000; t += 500) monitor.evaluate(t)
        expect(monitor.currentLevel).toBe('fallback')
        const next = new CameraSetTracker(
            starter('squat'),
            10,
            {},
            { rateMonitor: monitor }
        )
        expect(next.isTapCounting).toBe(true)
        expect(next.tap(15_000).map((e) => e.type)).toEqual([
            'started',
            'tapped',
        ])
        expect(next.count).toBe(1)
    })
})

describe('M4 — idle stop under camera noise', () => {
    for (const noise of [0.002, 0.004, 0.006, 0.008]) {
        it(`step-up, landmark noise σ ${noise}: counts and stops when the user stands still`, () => {
            const frames = new SyntheticPoseStream(new StepUp(), {
                seed: 72,
                noise,
            })
                .still(6000)
                .reps(6, 2000)
                .still(12_000)
                .frames()
            const { result, events } = runSet(starter('step-up'), frames)
            expect(Math.abs(result.achieved - 6)).toBeLessThanOrEqual(1)
            expect(
                events
                    .filter((e) => e.type === 'stopped')
                    .map((e) => (e as { reason: string }).reason)
            ).toEqual(['idle'])
        })
    }
})

describe('M9 — enrollment rejects noise', () => {
    for (const noise of [0.003, 0.006, 0.01]) {
        it(`a still clip with σ ${noise} is not a repetition`, () => {
            const clip = new SyntheticPoseStream(new StepUp(), {
                seed: 73,
                noise,
            })
                .still(10_000)
                .frames()
            const r = new MotionEnrollment().analyze(clip, 'side')
            expect(!r.ok && r.error.code).toBe('enrollment.no_repetition')
        })
    }
})

describe('M10 — reps before the set starts never leak into the result', () => {
    it('startOnFirstRep: false ignores early reps entirely', () => {
        const frames = new SyntheticPoseStream(new Squat(), { seed: 74 })
            .still(1500)
            .reps(3, 2000)
            .still(6000)
            .reps(5, 2000)
            .still(9000)
            .frames()
        const tracker = new CameraSetTracker(starter('squat'), undefined, {
            startOnFirstRep: false,
        })
        const { result } = runSet(starter('squat'), frames, undefined, tracker)
        expect(result.achieved).toBe(5)
    })

    it('startOnFirstRep: true starts with the first rep and counts it once', () => {
        const frames = new SyntheticPoseStream(new Squat(), { seed: 75 })
            .still(1500)
            .reps(5, 2000)
            .still(9000)
            .frames()
        const { result, events } = runSet(starter('squat'), frames)
        expect(result.achieved).toBe(5)
        expect(
            events
                .filter((e) => e.type === 'rep')
                .map((e) => (e as { count: number }).count)
        ).toEqual([1, 2, 3, 4, 5])
    })
})

/**
 * Trial #2, m8: the starter is only a starting point. The 5-rep trial calibrates it
 * (with the rest noise taken out of the range), and the calibrated template must count
 * within 5 % for every box × body × noise level, without counting rest or a held top.
 * The app never counts a workout with an uncalibrated starter (`MotionTemplate.isStarter`).
 */
describe('m8 — starter calibration matrix (box × torso × noise)', () => {
    const cases: [number, number, number][] = []
    for (const box of [0.1, 0.15, 0.2])
        for (const torso of [0.45, 0.52, 0.58])
            for (const noise of box >= 0.15
                ? [0.004, 0.008, 0.01]
                : [0.004, 0.008])
                cases.push([box, torso, noise])

    it.each(cases)(
        'box %s m, torso %s m, σ %s: calibrated count within 5 %, quiet at rest',
        { timeout: 30_000 },
        (box, torso, noise) => {
            for (const seed of [1, 2, 3]) {
                const model = new BodyModel(bodyWithTorso(torso))
                const movement = new StepUp(box)
                const trial = new SyntheticPoseStream(movement, {
                    seed: 100 + seed,
                    model,
                    noise,
                })
                    .still(2000)
                    .reps(5, 2000)
                    .still(2000)
                    .frames()
                const calibrated = new StarterCalibrator()
                    .fromTrial(starter('step-up'), trial)
                    .unwrap()
                const session = new RepCountingSession(calibrated)
                for (const f of new SyntheticPoseStream(movement, {
                    seed: 200 + seed,
                    model,
                    noise,
                })
                    .still(8000)
                    .reps(100, 2000, { tempoJitter: 0.25 })
                    // Standing still on the floor, then on the box, adds nothing.
                    .still(8000)
                    .holdTop(6000)
                    .still(6000)
                    .frames())
                    session.ingest(f)
                const count = session.snapshot().count
                expect(
                    Math.abs(count - 100),
                    `seed ${seed}: counted ${count}`
                ).toBeLessThanOrEqual(5)
            }
        }
    )

    /**
     * Trial #3, m8 residue: the full set through `CameraSetTracker` with 9 s of rest
     * before and after, so rest noise is exercised. Each case either refuses to calibrate
     * (the app asks for a new trial), falls back to tap counting (rest noise too close to
     * the threshold), or counts the 15 reps (two missed at most, never an invented one)
     * and stops by itself once the user rests.
     */
    const tracked: [number, number, number][] = []
    for (const box of [0.1, 0.15, 0.2, 0.25])
        for (const torso of [0.45, 0.58])
            for (const noise of [0.004, 0.008, 0.01, 0.012])
                tracked.push([box, torso, noise])

    it.each(tracked)(
        'box %s m, torso %s m, σ %s, 15 reps between 9 s rests: accurate and idle-stops, or says it cannot',
        { timeout: 30_000 },
        (box, torso, noise) => {
            for (const seed of [7, 8, 9]) {
                const model = new BodyModel(bodyWithTorso(torso))
                const movement = new StepUp(box)
                const trial = new SyntheticPoseStream(movement, {
                    seed: 100 + seed,
                    model,
                    noise,
                })
                    .still(2000)
                    .reps(5, 2000)
                    .still(2000)
                    .frames()
                const calibrated = new StarterCalibrator().fromTrial(
                    starter('step-up'),
                    trial
                )
                if (!calibrated.ok) continue // the app asks for a new trial
                const { events, result } = runSet(
                    starter('step-up'),
                    new SyntheticPoseStream(movement, {
                        seed: 200 + seed,
                        model,
                        noise,
                    })
                        .still(9000)
                        .reps(15, 2000, { tempoJitter: 0.25 })
                        .still(9000)
                        .frames(),
                    15,
                    new CameraSetTracker(calibrated.value, 15)
                )
                const label = `seed ${seed}: ${result.achieved} by ${result.countedBy}`
                const fellBack = events.some((e) => e.type === 'unreliable')
                const idle = events.some(
                    (e) => e.type === 'stopped' && e.reason === 'idle'
                )
                const honest = fellBack
                    ? result.countedBy === 'manual' && result.achieved === 0
                    : // Never an invented rep; a missed one (≤ 2) shows and is
                      // corrected with +1 (trial #4, M8: undercount over overcount).
                      result.achieved >= 13 && result.achieved <= 15 && idle
                expect(honest, `${label}, idle ${idle}`).toBe(true)
            }
        }
    )

    /**
     * Trial #3 → #5: this set used to count wrong, then fell back to taps. Since trial #5
     * the torso scale is smoothed over ~2 s instead of ~0.3 s, which takes most of the
     * camera noise out of the hip height: the camera now counts the 15 reps exactly.
     */
    it('the low-box, noisy-camera set that used to miscount now counts exactly', () => {
        const model = new BodyModel(bodyWithTorso(0.52))
        const movement = new StepUp(0.1)
        const trial = new SyntheticPoseStream(movement, {
            seed: 108,
            model,
            noise: 0.012,
        })
            .still(2000)
            .reps(5, 2000)
            .still(2000)
            .frames()
        const calibrated = new StarterCalibrator()
            .fromTrial(starter('step-up'), trial)
            .unwrap()
        const { events, result } = runSet(
            starter('step-up'),
            new SyntheticPoseStream(movement, {
                seed: 208,
                model,
                noise: 0.012,
            })
                .still(9000)
                .reps(15, 2000, { tempoJitter: 0.25 })
                .still(9000)
                .frames(),
            15,
            new CameraSetTracker(calibrated, 15)
        )
        expect(events.some((e) => e.type === 'unreliable')).toBe(false)
        expect(result).toMatchObject({ achieved: 15, countedBy: 'camera' })
    })

    /**
     * Trial #5, M8: rest noise is also judged by its tail (p99 of |level − median|)
     * against the far threshold, on still windows only. A history window may hold
     * movement, so its tail is not taken as rest noise.
     */
    it('falls back when the rest noise tail reaches the far threshold — judged on a still window only', () => {
        const still = (
            thresholds: { low: number; high: number },
            margin: number
        ) => {
            const tracker = new CameraSetTracker(
                { ...starter('step-up'), thresholds },
                10,
                { minFarTailMargin: margin }
            )
            const events: TrackerEvent[] = []
            for (const f of new SyntheticPoseStream(new StepUp(0.2), {
                seed: 5,
                noise: 0.004,
            })
                .still(6000)
                .frames())
                events.push(...tracker.ingest(f))
            return events.map((e) => e.type).filter((t) => t !== 'status')
        }
        // The ready pose comes at ~4.9 s: its window is judged.
        expect(still({ low: 0.025, high: 0.05 }, 1)).toEqual([
            'baseline',
            'ready',
        ])
        expect(still({ low: 0.025, high: 0.05 }, 50)).toEqual([
            'baseline',
            'ready',
            'unreliable',
        ])
        // Too narrow a band for a ready pose: only the history calibration, unjudged.
        expect(still({ low: 0.02, high: 0.03 }, 50)).toEqual(['baseline'])
    })

    it(
        'a 10 cm box at σ 0.01 either calibrates accurately or asks for a new trial — never a silent miscount',
        { timeout: 30_000 },
        () => {
            for (const seed of [1, 2, 3]) {
                const model = new BodyModel(bodyWithTorso(0.45))
                const movement = new StepUp(0.1)
                const trial = new SyntheticPoseStream(movement, {
                    seed: 100 + seed,
                    model,
                    noise: 0.01,
                })
                    .still(2000)
                    .reps(5, 2000)
                    .still(2000)
                    .frames()
                const calibrated = new StarterCalibrator().fromTrial(
                    starter('step-up'),
                    trial
                )
                if (!calibrated.ok) continue
                const counted = new EnrollmentTrial().evaluate(
                    calibrated.value,
                    trial
                ).counted
                const session = new RepCountingSession(calibrated.value)
                for (const f of new SyntheticPoseStream(movement, {
                    seed: 200 + seed,
                    model,
                    noise: 0.01,
                })
                    .still(1500)
                    .reps(100, 2000, { tempoJitter: 0.25 })
                    .still(1500)
                    .frames())
                    session.ingest(f)
                // When the 5-rep trial itself matches, the full set is accurate.
                const accurate = Math.abs(session.snapshot().count - 100) <= 5
                expect(counted !== 5 || accurate, `seed ${seed}`).toBe(true)
            }
        }
    )

    /**
     * Trial #4, M8: the Chief Justice's independent matrix. Low boxes on a noisy camera,
     * a 6 s lead with no ready pose, 17 reps on a 15 target (counting past the target
     * since N1) and 10 slow reps on 10. Rest noise used to cross both thresholds: a set
     * started on a noise "rep", or a phantom rep came in the rest after the last one,
     * and since N1 such reps are evidence for a goal increase. Now no set counts more
     * reps than were made; the honest outcomes are a new trial, tap counting, or a
     * visible undercount the user corrects with +1.
     */
    it(
        'the judge matrix (8–15 cm, σ 0.009–0.015, seeds 21–25): never an invented rep',
        { timeout: 120_000 },
        () => {
            const over: string[] = []
            let counted = 0
            for (const box of [0.08, 0.1, 0.12, 0.15])
                for (const torso of [0.45, 0.52, 0.58])
                    for (const noise of [0.009, 0.012, 0.015])
                        for (const seed of [21, 22, 23, 24, 25])
                            for (const [reps, tempo, target] of [
                                [17, 2000, 15],
                                [10, 3200, 10],
                            ] as const) {
                                const model = new BodyModel(
                                    bodyWithTorso(torso)
                                )
                                const movement = new StepUp(box)
                                const calibrated =
                                    new StarterCalibrator().fromTrial(
                                        starter('step-up'),
                                        new SyntheticPoseStream(movement, {
                                            seed: 100 + seed,
                                            model,
                                            noise,
                                        })
                                            .still(2000)
                                            .reps(5, 2000)
                                            .still(2000)
                                            .frames()
                                    )
                                if (!calibrated.ok) continue
                                const { events, result } = runSet(
                                    starter('step-up'),
                                    new SyntheticPoseStream(movement, {
                                        seed: 200 + seed,
                                        model,
                                        noise,
                                    })
                                        .still(6000)
                                        .reps(reps, tempo, {
                                            tempoJitter: 0.25,
                                        })
                                        .still(10_000)
                                        .frames(),
                                    target,
                                    new CameraSetTracker(
                                        calibrated.value,
                                        target
                                    )
                                )
                                if (events.some((e) => e.type === 'unreliable'))
                                    continue
                                counted += 1
                                if (result.achieved > reps)
                                    over.push(
                                        `${box} m, torso ${torso}, σ ${noise}, seed ${seed}, ${reps} reps → ${result.achieved}`
                                    )
                            }
            expect(over).toEqual([])
            // Most sets are still counted by the camera.
            expect(counted).toBeGreaterThan(180)
        }
    )
})
