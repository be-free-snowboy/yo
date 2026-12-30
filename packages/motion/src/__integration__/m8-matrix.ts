import { ExerciseLibrary, type StarterMotion } from '@yo/domain'
import {
    CameraSetTracker,
    StarterCalibrator,
    type TrackerEvent,
} from '../index'
import {
    BodyModel,
    StepUp,
    SyntheticPoseStream,
    bodyWithTorso,
    type StreamOptions,
} from '../testing'

/**
 * The Chief Justice's M8 matrix from trial #5 (`.trace/yo-mvp/p7-mobile-app_trial_result.md`
 * §3): a step-up starter calibrated by the user's own 5-rep trial, then one camera set
 * per script, on every box × torso × camera noise, at 24 fps and at 15 fps with 10 %
 * dropped frames. Shared by the regression tests (`m8-matrix-*.int.test.ts`).
 */
export const M8_BOXES = [0.08, 0.1, 0.12, 0.15, 0.2, 0.25] as const
export const M8_TORSOS = [0.45, 0.52, 0.58] as const
export const M8_NOISES = [0.006, 0.009, 0.012, 0.015] as const

export interface M8Rate {
    readonly fps: number
    readonly dropRate?: number
}
/** Seeds 41–50 at the default 24 fps; 51–53 on a slow phone (15 fps, 10 % dropped). */
export const M8_FAST: M8Rate = { fps: 24 }
export const M8_SLOW: M8Rate = { fps: 15, dropRate: 0.1 }

export interface M8Script {
    readonly id: string
    readonly target: number
    /** The set as the user performs it; the stream's ground truth is the reps made. */
    readonly build: (
        s: SyntheticPoseStream,
        tailMs: number
    ) => SyntheticPoseStream
}

export const M8_SCRIPTS: readonly M8Script[] = [
    {
        id: 'S1 6 s lead, 17 at 2 s on 15',
        target: 15,
        build: (s, tail) =>
            s.still(6000).reps(17, 2000, { tempoJitter: 0.25 }).still(tail),
    },
    {
        id: 'S2 3 s lead, 12 at 1.6 s on 12',
        target: 12,
        build: (s, tail) =>
            s.still(3000).reps(12, 1600, { tempoJitter: 0.3 }).still(tail),
    },
    {
        id: 'S3 no lead, 10 at 2.5 s on 10',
        target: 10,
        build: (s, tail) => s.reps(10, 2500).still(tail),
    },
    {
        id: 'S4 25 s standing still on 10',
        target: 10,
        build: (s) => s.still(25_000),
    },
    {
        id: 'S5 8, a 5 s pause, 7 on 15',
        target: 15,
        build: (s, tail) =>
            s.still(4000).reps(8, 2000).still(5000).reps(7, 2000).still(tail),
    },
    {
        id: 'S6 5, a 3 s half step, 5 on 10',
        target: 10,
        build: (s, tail) =>
            s
                .still(4000)
                .reps(5, 2000)
                .partial(3000, 0.5)
                .reps(5, 2000)
                .still(tail),
    },
    {
        id: 'S7 12 slow at 3.5 s on 10',
        target: 10,
        build: (s, tail) => s.still(4000).reps(12, 3500).still(tail),
    },
]

export type M8Outcome =
    /** The trial did not calibrate: the app asks for a new trial. */
    | 'noTemplate'
    /** The camera gave up (`unreliable` or the 10 Hz gate): taps count. */
    | 'fallback'
    | 'exact'
    | 'under'
    /** More reps than were made, counted by the camera without a word. */
    | 'over'

export interface M8Case {
    readonly script: M8Script
    readonly box: number
    readonly torso: number
    readonly noise: number
    readonly seed: number
    readonly rate: M8Rate
}

export interface M8Result {
    readonly label: string
    readonly outcome: M8Outcome
    readonly made: number
    readonly achieved: number
    /** Candidate reps the counter rejected, by reason. */
    readonly rejected: Readonly<Record<string, number>>
}

const library = new ExerciseLibrary()
const stepUp: StarterMotion = library.get('step-up')!.starter!

export function m8Cases(
    seeds: readonly number[],
    rate: M8Rate,
    scripts: readonly M8Script[] = M8_SCRIPTS
): M8Case[] {
    const cases: M8Case[] = []
    for (const seed of seeds)
        for (const box of M8_BOXES)
            for (const torso of M8_TORSOS)
                for (const noise of M8_NOISES)
                    for (const script of scripts)
                        cases.push({ script, box, torso, noise, seed, rate })
    return cases
}

/**
 * Runs the cases. The calibration trial is shared by every script of one
 * box × torso × noise × seed, as on a device (one trial, many sets).
 */
export function runM8(cases: readonly M8Case[]): M8Result[] {
    const calibrations = new Map<string, ReturnType<typeof calibrate>>()
    return cases.map((c) => {
        const key = `${c.box}/${c.torso}/${c.noise}/${c.seed}/${c.rate.fps}`
        let calibrated = calibrations.get(key)
        if (!calibrated) {
            calibrated = calibrate(c)
            calibrations.set(key, calibrated)
        }
        return runCase(c, calibrated)
    })
}

function streamOptions(c: M8Case, seed: number): Partial<StreamOptions> {
    return {
        seed,
        model: new BodyModel(bodyWithTorso(c.torso)),
        noise: c.noise,
        fps: c.rate.fps,
        ...(c.rate.dropRate !== undefined ? { dropRate: c.rate.dropRate } : {}),
    }
}

function calibrate(c: M8Case) {
    return new StarterCalibrator().fromTrial(
        stepUp,
        new SyntheticPoseStream(
            new StepUp(c.box),
            streamOptions(c, 300 + c.seed)
        )
            .still(2000)
            .reps(5, 2000)
            .still(2000)
            .frames()
    )
}

function runCase(
    c: M8Case,
    calibrated: ReturnType<typeof calibrate>
): M8Result {
    const label = `${c.script.id} | box ${c.box * 100} cm, torso ${c.torso}, σ ${c.noise}, seed ${c.seed}, ${c.rate.fps} fps`
    const stream = c.script.build(
        new SyntheticPoseStream(
            new StepUp(c.box),
            streamOptions(c, 400 + c.seed)
        ),
        // An 8–12 s still tail ends every script.
        8000 + (c.seed % 3) * 2000
    )
    const made = stream.groundTruthReps
    if (!calibrated.ok)
        return { label, outcome: 'noTemplate', made, achieved: 0, rejected: {} }
    const tracker = new CameraSetTracker(calibrated.value, c.script.target)
    const events: TrackerEvent[] = []
    for (const f of stream.frames()) events.push(...tracker.ingest(f))
    const result = tracker.result()
    const fellBack =
        result.countedBy !== 'camera' ||
        events.some((e) => e.type === 'unreliable')
    const outcome: M8Outcome = fellBack
        ? 'fallback'
        : result.achieved > made
          ? 'over'
          : result.achieved < made
            ? 'under'
            : 'exact'
    const rejected: Record<string, number> = {}
    for (const e of events)
        if (e.type === 'rejected')
            rejected[e.reason] = (rejected[e.reason] ?? 0) + 1
    return { label, outcome, made, achieved: result.achieved, rejected }
}

export function tally(results: readonly M8Result[]): Record<M8Outcome, number> {
    const out: Record<M8Outcome, number> = {
        noTemplate: 0,
        fallback: 0,
        exact: 0,
        under: 0,
        over: 0,
    }
    for (const r of results) out[r.outcome] += 1
    return out
}

/** What the regression tests check on one seed's sets. */
export interface M8Honesty {
    /** Sets that counted more reps than were made, labelled. Must be empty. */
    readonly over: readonly string[]
    /** Exact sets among camera-counted ones. */
    readonly exactShare: number
    /** Camera-counted sets among those with a calibrated template. */
    readonly cameraShare: number
    readonly tally: Record<M8Outcome, number>
}

/**
 * No set may count more reps than were made (a user standing still gets none), and
 * honest counting must not collapse into misses or tap fallbacks. The floors the tests
 * set (75 %) sit well under what trial #5's fix measured per seed: exact on 84–100 % of
 * camera-counted sets, the camera counting 84–100 % of the calibrated ones.
 */
export function honesty(results: readonly M8Result[]): M8Honesty {
    const t = tally(results)
    const counted = t.exact + t.under + t.over
    return {
        over: results
            .filter((r) => r.outcome === 'over')
            .map((r) => `${r.label}: ${r.made} made, ${r.achieved} counted`),
        exactShare: counted > 0 ? t.exact / counted : 0,
        cameraShare: counted > 0 ? counted / (counted + t.fallback) : 0,
        tally: t,
    }
}
