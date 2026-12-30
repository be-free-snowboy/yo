import type { CountedBy } from '@yo/domain'
import type { PoseFrame } from '../pose/pose-frame'
import type { MovementLevel } from '../form/form-monitor'
import {
    SetActivityDetector,
    type ActivityEvent,
    type ActivityOptions,
    ACTIVITY_DEFAULTS,
    NOISE_WINDOW_MS,
    type LevelSpread,
} from '../activity/set-activity-detector'
import {
    InferenceRateMonitor,
    type RateLevel,
    type RateMonitorOptions,
    type RateTransition,
} from '../quality/inference-rate-monitor'
import {
    RepCountingSession,
    type CountingSpec,
    type RepCountingOptions,
    type RepEvent,
    type TrackingStatus,
} from './rep-counting-session'

export type TrackerEvent =
    | RepEvent
    | ActivityEvent
    | ({ readonly type: 'rate' } & RateTransition)
    /**
     * The camera was abandoned for tap counting because at the ready pose the rest noise
     * reaches too close to the near threshold: counting would miss rests or invent reps.
     */
    | {
          readonly type: 'unreliable'
          readonly reason: 'restNoise'
          readonly at: number
          /** Distance from rest to the near threshold, in measured noise σ. */
          readonly margin: number
      }

export interface CameraSetOptions {
    readonly counting: Partial<RepCountingOptions>
    readonly activity: Partial<ActivityOptions>
    readonly rate: Partial<RateMonitorOptions>
    /** Start the set on the first valid rep even without the ready pose. */
    readonly startOnFirstRep: boolean
    /** Still window that calibrates a height baseline when no ready pose came yet. */
    readonly stillCalibrationMs: number
    /**
     * Least distance, in rest-noise σ, between rest and the near threshold (trial #3,
     * m8). Below it (a low box on a noisy camera) the set falls back to tap counting
     * instead of counting silently wrong. Tuned on the box × torso × noise matrix in
     * robustness.int.test.ts: the one silent failure measured 2.9 σ, every accurate set
     * at least 3.3 σ.
     */
    readonly minRestMargin: number
    /**
     * Least distance from rest to the far threshold, in units of the rest noise's
     * tail (p99 of |level − median| over the still window; trial #5, M8). Below 1 the
     * noise of a user standing still already reaches the far side, where only a rep
     * should go: the camera cannot tell a rep from noise, and the set falls back to
     * taps. Judged on still windows only (ready pose, still calibration), because a
     * window taken from history may hold movement.
     */
    readonly minFarTailMargin: number
}

const DEFAULTS: CameraSetOptions = {
    counting: {},
    activity: {},
    rate: {},
    startOnFirstRep: true,
    stillCalibrationMs: 1000,
    minRestMargin: 1.3,
    minFarTailMargin: 1,
}

/**
 * Thresholds sit at 30 % and 70 % of the user's range (enrollment and starters alike), so
 * the range and the rest level follow from the thresholds alone.
 */
const NEAR_SHARE = 0.3
const FAR_SHARE = 0.7

/** Rest noise σ multiples still read as rest by the activity detector. */
const ACTIVITY_REST_SIGMAS = 2.5

export interface CameraSetDeps {
    /**
     * Shared across the sets of one workout so the 10 Hz gate's verdict (especially
     * `fallback`) persists instead of being re-learnt every set (M8).
     */
    readonly rateMonitor: InferenceRateMonitor
}

export interface CameraSetResult {
    readonly achieved: number
    readonly corrections: number
    readonly countedBy: Extract<CountedBy, 'camera' | 'manual'>
    readonly range?: number
    readonly avgHz?: number
    readonly startedAt?: number
    readonly stoppedAt?: number
}

/**
 * Everything the camera does for one set (P1 "화면을 한 번도 만지지 않음"):
 * counts reps (also past the target, which is how a goal earns an increase), starts
 * the set from the ready pose, stops it shortly after the user stops moving, and watches the inference rate (10 Hz gate). When the gate falls
 * back, camera counting freezes and reps come from taps (not corrections).
 *
 * Counts are reported relative to the set start: reps made before the set started
 * never leak into `achieved`.
 */
export class CameraSetTracker {
    private readonly options: CameraSetOptions
    private readonly spec: CountingSpec
    private readonly counting: RepCountingSession
    private readonly activity: SetActivityDetector
    private readonly rate: InferenceRateMonitor
    private offset = 0
    private fallenBack: boolean
    /** Rest noise σ (signal level) measured when rest was first known. */
    private restNoise = 0
    private startedAt: number | undefined
    private stoppedAt: number | undefined
    private lastLevel: MovementLevel | null = null
    /** Frames being counted again must not look like new inferences. */
    private replaying = false
    /** Taps counted a part of this set, even if the camera came back later. */
    private tapped: boolean

    constructor(
        spec: CountingSpec,
        private readonly targetReps: number | undefined,
        options: Partial<CameraSetOptions> = {},
        deps: Partial<CameraSetDeps> = {}
    ) {
        this.options = { ...DEFAULTS, ...options }
        this.spec = spec
        this.counting = new RepCountingSession(spec, {
            ...this.options.counting,
            // The tracker owns calibration: from the ready pose or a still window.
            baseline: { ...this.options.counting.baseline, mode: 'external' },
        })
        this.activity = new SetActivityDetector(
            spec.thresholds.high - spec.thresholds.low,
            targetReps,
            this.options.activity
        )
        this.rate =
            deps.rateMonitor ?? new InferenceRateMonitor(this.options.rate)
        this.fallenBack = this.rate.currentLevel === 'fallback'
        this.tapped = this.fallenBack
    }

    get rateLevel(): RateLevel {
        return this.rate.currentLevel
    }

    get trackingStatus(): TrackingStatus {
        return this.counting.snapshot().status
    }

    get isActive(): boolean {
        return this.activity.current.kind === 'active'
    }

    get isStopped(): boolean {
        return this.activity.current.kind === 'stopped'
    }

    /** True once the camera has been abandoned for tap counting in this set. */
    get isTapCounting(): boolean {
        return this.fallenBack
    }

    /** Reps of this set (since it started). */
    get count(): number {
        return this.isActive || this.isStopped
            ? this.counting.snapshot().count - this.offset
            : 0
    }

    /** How deep into the movement the user is now; `null` while it cannot be measured. */
    get level(): MovementLevel | null {
        return this.lastLevel
    }

    /** When the hands-free countdown ends, while one runs (the ready pose was seen). */
    get startsAt(): number | undefined {
        const state = this.activity.current
        return state.kind === 'countdown' ? state.startsAt : undefined
    }

    /** The user moved out of place: the countdown must begin again. */
    cancelCountdown(): void {
        this.activity.rearm()
    }

    /** A first repetition was seen and waits for the second one to confirm it. */
    get hasPendingRep(): boolean {
        return !this.fallenBack && this.counting.hasPendingRep
    }

    /** The camera cannot be used any more in this set: taps count from here. */
    abandon(): void {
        this.fallenBack = true
        this.tapped = true
        this.lastLevel = null
    }

    /** Counts by camera again after it was abandoned; what taps counted stays. */
    revive(): void {
        this.fallenBack = false
        this.rate.rearm()
        this.counting.discardPending()
    }

    /**
     * Counts repetitions the camera already saw (the ones a new user's template was
     * learned from) and goes on from there. The set is running afterwards.
     *
     * @param reps how many repetitions those frames are known to hold.
     */
    replay(frames: readonly PoseFrame[], reps: number): TrackerEvent[] {
        this.replaying = true
        const events: TrackerEvent[] = []
        for (const frame of frames) events.push(...this.ingest(frame))
        this.replaying = false
        const at = frames.at(-1)?.timestampMs ?? 0
        // Resting for long between the first repetitions must not end the set in replay.
        if (!this.isActive)
            events.push(
                ...this.resumeActive(at, Math.max(this.count, 0))
            )
        while (this.count < reps) this.counting.tap(at)
        return events
    }

    private resumeActive(at: number, counted: number): TrackerEvent[] {
        this.stoppedAt = undefined
        const started = this.activity.startNow(at, counted)
        if (this.startedAt !== undefined) return []
        const events: TrackerEvent[] = []
        this.begin(started, this.counting.snapshot().count, events)
        return events
    }

    /**
     * Takes a frame for the inference rate only: the body is not placed well enough yet
     * for its movement to mean anything.
     */
    observeRate(frame: PoseFrame): TrackerEvent[] {
        const events: TrackerEvent[] = []
        this.pushRate(this.rate.record(frame.timestampMs), events)
        this.lastLevel = null
        return events
    }

    ingest(frame: PoseFrame): TrackerEvent[] {
        const events: TrackerEvent[] = []
        const t = frame.timestampMs
        if (!this.replaying) this.pushRate(this.rate.record(t), events)
        if (this.isStopped || this.fallenBack) return events

        const result = this.counting.ingest(frame)
        this.lastLevel = this.levelOf(result.value)
        for (const e of result.events) {
            if (e.type === 'baseline' && e.reason === 'calibrated') {
                // No still moment came: the session settled its own rest level from
                // history. Judge the rest noise over the last second instead.
                events.push(e)
                const unreliable = this.checkRestNoise(
                    0,
                    t,
                    this.activity.levelSpread(t, NOISE_WINDOW_MS),
                    // The history may hold movement: its tail is not rest noise.
                    false
                )
                if (unreliable) {
                    events.push(unreliable)
                    return events
                }
                continue
            }
            if (e.type !== 'rep') {
                events.push(e)
                continue
            }
            if (!this.isActive) {
                // A rep completed before the set started only counts when the user simply
                // started moving without a ready pose; it then starts the set.
                if (
                    !this.options.startOnFirstRep ||
                    this.activity.current.kind === 'countdown'
                )
                    continue
                // A confirmed opening pair arrives together: the set started with
                // the first of them.
                this.begin(
                    this.activity.startNow(e.at - e.durationMs),
                    e.count - 1,
                    events
                )
            }
            events.push({ ...e, count: e.count - this.offset })
        }

        const calibrated = this.counting.isCalibrated
        const sample = {
            at: t,
            // Before a height baseline exists, judge stillness on the raw value and
            // treat a still body as "at rest" (the ready pose calibrates the baseline).
            value: calibrated ? result.value : result.smoothedRaw,
            raw: result.smoothedRaw,
            // A rep waiting for its confirming pair means the user may be moving: no
            // ready pose (and no baseline recalibration) until it is settled.
            atRest:
                !(this.counting.hasPendingRep && !this.isActive) &&
                (calibrated
                    ? result.value !== null &&
                      this.isRestForActivity(result.value)
                    : result.smoothedRaw !== null),
            reps: this.isActive ? result.count - this.offset : 0,
        }
        for (const e of this.activity.update(sample)) {
            if (e.type === 'ready') {
                this.counting.calibrateBaseline(e.restValue)
                const unreliable = this.checkRestNoise(
                    e.restValue,
                    e.at,
                    this.activity.levelSpread(
                        e.at,
                        this.options.activity.readyHoldMs ??
                            ACTIVITY_DEFAULTS.readyHoldMs
                    ),
                    true
                )
                if (unreliable) {
                    events.push(e, unreliable)
                    return events
                }
            }
            if (e.type === 'started') {
                // A rep still waiting for confirmation came before the set: it
                // never counts, and the set's first rep waits for its own pair.
                this.counting.discardPending()
                this.begin(e, this.counting.snapshot().count, events)
                continue
            }
            if (e.type === 'stopped') this.stoppedAt = e.at
            events.push(e)
        }
        if (this.counting.usesBaseline && !this.counting.isCalibrated) {
            const rest = this.activity.stillRest(
                t,
                this.options.stillCalibrationMs
            )
            if (rest !== null) {
                this.counting.calibrateBaseline(rest.restRaw)
                const unreliable = this.checkRestNoise(
                    rest.restRaw,
                    t,
                    // Only the still window itself is known to be rest.
                    this.activity.levelSpread(
                        t,
                        this.options.stillCalibrationMs
                    ),
                    true
                )
                if (unreliable) events.push(unreliable)
            }
        }
        return events
    }

    /** Re-checks the inference rate when no frames arrive (call on a timer). */
    tick(now: number): TrackerEvent[] {
        const events: TrackerEvent[] = []
        this.pushRate(this.rate.evaluate(now), events)
        return events
    }

    adjust(delta: 1 | -1, at: number): TrackerEvent[] {
        const e = this.counting.adjust(delta, at)
        if (!e) return []
        return [{ ...e, count: e.count - this.offset }]
    }

    /** One rep counted by tapping (after the camera fell back). Starts the set if needed. */
    tap(at: number): TrackerEvent[] {
        if (this.isStopped) return []
        const events: TrackerEvent[] = []
        if (!this.isActive)
            this.begin(
                this.activity.startNow(at),
                this.counting.snapshot().count,
                events
            )
        const e = this.counting.tap(at)
        events.push(
            { ...e, count: e.count - this.offset },
            ...this.stopAtTarget(at)
        )
        return events
    }

    start(at: number): TrackerEvent[] {
        if (this.isActive || this.isStopped) return []
        const events: TrackerEvent[] = []
        this.begin(
            this.activity.startNow(at),
            this.counting.snapshot().count,
            events
        )
        return events
    }

    stop(at: number): TrackerEvent[] {
        const e = this.activity.stopNow(at)
        if (!e) return []
        this.stoppedAt = at
        return [e]
    }

    result(): CameraSetResult {
        const snap = this.counting.snapshot()
        const avgHz = this.rate.averageHz()
        return {
            achieved: Math.max(0, this.count),
            corrections: snap.corrections,
            countedBy: this.tapped ? 'manual' : 'camera',
            ...(snap.meanRange !== undefined ? { range: snap.meanRange } : {}),
            ...(avgHz !== undefined ? { avgHz } : {}),
            ...(this.startedAt !== undefined
                ? { startedAt: this.startedAt }
                : {}),
            ...(this.stoppedAt !== undefined
                ? { stoppedAt: this.stoppedAt }
                : {}),
        }
    }

    private begin(
        started: ActivityEvent,
        offset: number,
        events: TrackerEvent[]
    ): void {
        if (started.type !== 'started') return
        this.offset = offset
        this.startedAt = started.at
        events.push(started)
    }

    /** Tap counting (camera fell back) ends at the target: taps prove nothing more. */
    private stopAtTarget(at: number): TrackerEvent[] {
        if (
            !this.fallenBack ||
            this.targetReps === undefined ||
            !this.isActive ||
            this.count < this.targetReps
        )
            return []
        const stop = this.activity.stopNow(at)
        if (!stop) return []
        this.stoppedAt = at
        return [stop]
    }

    /** Falls back to taps when rest noise reaches too close to the near threshold. */
    /**
     * Rest as the activity detector sees it: the counter's rest region, widened on a
     * noisy camera to the measured rest noise (height signals, relative to rest), so
     * standing still reads as still and the set stops by itself instead of collecting
     * phantom reps (trial #4, M8). Counting itself keeps the template's thresholds.
     */
    private isRestForActivity(value: number): boolean {
        if (this.counting.isRestValue(value)) return true
        return (
            this.counting.usesBaseline &&
            Math.abs(value) <= ACTIVITY_REST_SIGMAS * this.restNoise
        )
    }

    private checkRestNoise(
        restRaw: number,
        at: number,
        spread: LevelSpread,
        still: boolean
    ): Extract<TrackerEvent, { type: 'unreliable' }> | undefined {
        if (this.fallenBack) return undefined
        const noise = spread.sigma
        if (!(noise > 0)) return undefined
        this.restNoise = Math.max(this.restNoise, noise)
        const { low, high } = this.spec.thresholds
        const [near, far] =
            this.spec.restSide === 'low' ? [low, high] : [high, low]
        const rest = this.counting.usesBaseline ? 0 : restRaw
        const margin = Math.abs(near - rest) / noise
        const farMargin =
            still && spread.tail > 0
                ? Math.abs(far - rest) / spread.tail
                : Number.POSITIVE_INFINITY
        if (
            margin >= this.options.minRestMargin &&
            farMargin >= this.options.minFarTailMargin
        )
            return undefined
        this.abandon()
        return { type: 'unreliable', reason: 'restNoise', at, margin }
    }

    private levelOf(value: number | null): MovementLevel | null {
        if (value === null) return null
        const { low, high } = this.spec.thresholds
        const range = (high - low) / (FAR_SHARE - NEAR_SHARE)
        const away =
            this.spec.restSide === 'low'
                ? value - (low - NEAR_SHARE * range)
                : high + NEAR_SHARE * range - value
        return {
            progress: Math.min(1.25, Math.max(0, away / range)),
            mark: FAR_SHARE,
        }
    }

    private pushRate(
        transition: RateTransition | null,
        events: TrackerEvent[]
    ): void {
        if (!transition) return
        if (transition.to === 'fallback') this.abandon()
        events.push({ type: 'rate', ...transition })
    }
}
