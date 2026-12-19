import type {
    MotionTemplate,
    RepDurationRange,
    RepThresholds,
    RestSide,
    SignalSpec,
} from '@yo/domain'
import { BodyNormalizer, type NormalizedPose } from '../pose/body-normalizer'
import type { PoseFrame } from '../pose/pose-frame'
import {
    SignalExtractorFactory,
    type SignalExtractor,
} from '../signals/signal-extractor'
import { OneEuroFilter, type OneEuroOptions } from '../signals/one-euro-filter'
import { HysteresisRepCounter, type CounterPhase } from './hysteresis-counter'
import { RepConsistency, type RepConsistencyOptions } from './rep-consistency'
import { RepGate, type RejectionReason, type RepGateOptions } from './rep-gate'
import { RestBaseline, type RestBaselineOptions } from './rest-baseline'

/** What the counter needs from a motion template. */
export type CountingSpec = Pick<
    MotionTemplate,
    'signal' | 'thresholds' | 'restSide' | 'repMs'
>

export type TrackingStatus = 'calibrating' | 'tracking' | 'outOfFrame'

export type RepEvent =
    | {
          readonly type: 'rep'
          readonly count: number
          readonly at: number
          readonly durationMs: number
          readonly range: number
      }
    | {
          readonly type: 'rejected'
          readonly reason: RejectionReason
          readonly at: number
      }
    | {
          readonly type: 'status'
          readonly status: TrackingStatus
          readonly at: number
      }
    | {
          readonly type: 'adjusted'
          readonly count: number
          readonly delta: 1 | -1
          readonly at: number
      }
    | { readonly type: 'tapped'; readonly count: number; readonly at: number }
    | {
          readonly type: 'baseline'
          readonly reason: 'calibrated' | 'healed'
          readonly at: number
      }

export interface FrameResult {
    readonly events: readonly RepEvent[]
    readonly count: number
    readonly status: TrackingStatus
    /** Filtered, baseline-relative signal value (null when not visible or calibrating). */
    readonly value: number | null
    /** Unfiltered absolute signal value (null when not visible). */
    readonly raw: number | null
    /** Absolute signal value, smoothed like `value` (for stillness before calibration). */
    readonly smoothedRaw: number | null
    readonly phase: CounterPhase
}

export interface RepCountingSnapshot {
    readonly count: number
    readonly cameraReps: number
    readonly taps: number
    readonly corrections: number
    readonly rejected: Readonly<Record<RejectionReason, number>>
    /** Mean range of motion of accepted reps (degrees or torso lengths). */
    readonly meanRange: number | undefined
    readonly status: TrackingStatus
}

export interface RepCountingOptions {
    readonly filter: Partial<OneEuroOptions>
    readonly gate: Partial<RepGateOptions>
    readonly baseline: Partial<RestBaselineOptions>
    readonly consistency: Partial<RepConsistencyOptions>
    /** Missing pose data for this long switches the status to `outOfFrame`. */
    readonly outOfFrameMs: number
    /**
     * Hold the session's first camera rep until a second rep of the same shape follows
     * within `repMs.max`; then both count (trial #5, M8). A lone excursion out of
     * stillness is how camera noise invents a rep; a person repeats the movement.
     */
    readonly confirmFirstRep: boolean
}

/** A camera rep that passed the gate: what is counted, and what an opening pair compares. */
interface CameraRep {
    /** When it ended (the return to rest). */
    readonly at: number
    readonly durationMs: number
    readonly range: number
    readonly farMs: number
}

const DEFAULTS: RepCountingOptions = {
    filter: {},
    gate: {},
    baseline: {},
    consistency: {},
    outOfFrameMs: 500,
    confirmFirstRep: true,
}

/** Collaborators, injectable for tests and alternative pose sources (DIP). */
export interface RepCountingDeps {
    readonly factory: SignalExtractorFactory
    readonly normalizer: BodyNormalizer
}

/**
 * Facade over the per-frame pipeline: normalize → extract → (rest baseline) → filter
 * → hysteresis → gates. One instance per set. Also records manual +/− corrections
 * (a count-quality diagnostic) and taps (the counting method after the 10 Hz gate
 * falls back — taps are not corrections).
 */
export class RepCountingSession {
    private readonly normalizer: BodyNormalizer
    private readonly extractor: SignalExtractor
    private readonly filter: OneEuroFilter
    private readonly rawFilter: OneEuroFilter
    private readonly counter: HysteresisRepCounter
    private readonly gate: RepGate
    private readonly baseline: RestBaseline | undefined
    private readonly options: RepCountingOptions

    private count = 0
    private cameraReps = 0
    private taps = 0
    private corrections = 0
    private readonly rangeSum = { total: 0, n: 0 }
    private readonly rejected: Record<RejectionReason, number> = {
        tooFast: 0,
        tooSlow: 0,
        outOfFrame: 0,
        shallow: 0,
        brief: 0,
        unconfirmed: 0,
    }
    /** The session's first rep, held until a second rep confirms it (trial #5, M8). */
    private pending: CameraRep | undefined
    private readonly consistency: RepConsistency
    private status: TrackingStatus
    private lastVisibleAt: number | undefined
    private longestGapInRep = 0
    private lastTimestamp: number | undefined

    constructor(
        readonly spec: CountingSpec,
        options: Partial<RepCountingOptions> = {},
        deps: Partial<RepCountingDeps> = {}
    ) {
        this.options = { ...DEFAULTS, ...options }
        this.normalizer = deps.normalizer ?? new BodyNormalizer()
        this.extractor = (deps.factory ?? new SignalExtractorFactory()).create(
            spec.signal
        )
        this.filter = new OneEuroFilter(this.options.filter)
        this.rawFilter = new OneEuroFilter(this.options.filter)
        this.counter = new HysteresisRepCounter(spec.thresholds, spec.restSide)
        this.gate = new RepGate(spec.repMs, this.options.gate)
        this.consistency = new RepConsistency(
            spec.repMs.min,
            SignalExtractorFactory.needsBaseline(spec.signal)
                ? Math.abs(
                      spec.restSide === 'low'
                          ? spec.thresholds.high
                          : spec.thresholds.low
                  )
                : 0,
            this.options.consistency
        )
        const gap = spec.thresholds.high - spec.thresholds.low
        this.baseline = SignalExtractorFactory.needsBaseline(spec.signal)
            ? new RestBaseline(spec.restSide, gap, this.options.baseline)
            : undefined
        this.status = this.baseline ? 'calibrating' : 'tracking'
    }

    /** Whether the signal is measured against a rest baseline (height signals). */
    get usesBaseline(): boolean {
        return this.baseline !== undefined
    }

    get isCalibrated(): boolean {
        return this.baseline?.isCalibrated ?? true
    }

    get phase(): CounterPhase {
        return this.counter.currentPhase
    }

    /** (Re)seeds the rest baseline (raw height) from the ready-pose window. */
    calibrateBaseline(rawRestValue: number): void {
        if (!this.baseline) return
        const first = !this.baseline.isCalibrated
        this.baseline.calibrate(rawRestValue)
        if (!first) {
            // A new rest level invalidates the filter state and any half excursion.
            this.filter.reset()
            this.counter.reset()
            this.pending = undefined
        }
        if (this.status === 'calibrating') this.status = 'tracking'
    }

    ingest(frame: PoseFrame): FrameResult {
        const events: RepEvent[] = []
        const t = frame.timestampMs
        const pose: NormalizedPose | null = this.normalizer.normalize(frame)
        const raw = pose ? this.extractor.extract(pose) : null
        this.lastTimestamp = t

        if (raw === null) {
            this.trackGap(t)
            if (
                this.lastVisibleAt !== undefined &&
                t - this.lastVisibleAt > this.options.outOfFrameMs
            ) {
                this.setStatus('outOfFrame', t, events)
            }
            return this.result(events, null, null, null)
        }

        const scale = this.extractor.naturalScale
        const smoothedRaw = this.rawFilter.filter(raw / scale, t) * scale
        if (this.lastVisibleAt !== undefined)
            this.longestGapInRep = Math.max(
                this.longestGapInRep,
                t - this.lastVisibleAt
            )
        this.lastVisibleAt = t

        if (this.baseline) {
            const change = this.baseline.observe(raw, t)
            if (change) {
                events.push({ type: 'baseline', reason: change, at: t })
                if (change === 'healed') {
                    this.filter.reset()
                    this.counter.reset()
                    this.pending = undefined
                }
            }
            if (!this.baseline.isCalibrated) {
                this.setStatus('calibrating', t, events)
                return this.result(events, null, raw, smoothedRaw)
            }
        }
        this.setStatus('tracking', t, events)

        const relative = raw - (this.baseline?.current ?? 0)
        const value = this.filter.filter(relative / scale, t) * scale
        const candidate = this.counter.update(value, t)
        // Follow slow drift only while clearly settled at rest, never during the excursion.
        if (
            this.baseline &&
            this.counter.currentPhase === 'rest' &&
            this.isSettled(value)
        ) {
            this.baseline.track(raw)
        }

        if (this.counter.currentPhase === 'rest' && candidate === null)
            this.longestGapInRep = 0
        this.expirePending(t, events)
        if (candidate) {
            const rep: CameraRep = {
                at: t,
                durationMs: candidate.durationMs,
                range: Math.abs(candidate.extreme - candidate.restValue),
                farMs: candidate.farMs,
            }
            const opening =
                this.options.confirmFirstRep && this.cameraReps === 0
            const reason =
                this.gate.evaluate(candidate, this.longestGapInRep) ??
                // The opening pair is judged in `open`.
                (opening
                    ? null
                    : this.consistency.evaluate(rep.range, rep.durationMs))
            this.longestGapInRep = 0
            if (reason) this.reject(reason, t, events)
            else if (opening) this.open(rep, events)
            else this.countRep(rep, events)
        }
        return this.result(events, value, raw, smoothedRaw)
    }

    /**
     * Forgets a first rep still waiting for confirmation (the set starts from the
     * ready pose: nothing before it counts).
     */
    discardPending(): void {
        this.pending = undefined
    }

    /** Whether a first rep is waiting for a second one to confirm it. */
    get hasPendingRep(): boolean {
        return this.pending !== undefined
    }

    /** Manual +/− from the big on-screen buttons; never goes below zero. */
    adjust(
        delta: 1 | -1,
        at: number = this.lastTimestamp ?? 0
    ): Extract<RepEvent, { type: 'adjusted' }> | null {
        if (delta === -1 && this.count === 0) return null
        this.count += delta
        this.corrections += 1
        return { type: 'adjusted', count: this.count, delta, at }
    }

    /** One rep counted by tapping (camera fallback). Not a correction. */
    tap(
        at: number = this.lastTimestamp ?? 0
    ): Extract<RepEvent, { type: 'tapped' }> {
        this.count += 1
        this.taps += 1
        return { type: 'tapped', count: this.count, at }
    }

    snapshot(): RepCountingSnapshot {
        return {
            count: this.count,
            cameraReps: this.cameraReps,
            taps: this.taps,
            corrections: this.corrections,
            rejected: { ...this.rejected },
            meanRange:
                this.rangeSum.n > 0
                    ? this.rangeSum.total / this.rangeSum.n
                    : undefined,
            status: this.status,
        }
    }

    /** Whether a filtered value lies in the rest region (used by set activity detection). */
    isRestValue(value: number): boolean {
        return this.counter.isAtRest(value)
    }

    /**
     * The session's opening pair. The first rep must pass the first-rep checks and
     * then waits; the next rep that passes the gate and has the same shape confirms
     * it, and both count. A rep that does not confirm the waiting one replaces it if
     * it passes the first-rep checks itself.
     */
    private open(rep: CameraRep, events: RepEvent[]): void {
        const first = this.pending
        if (first && this.consistency.confirms(first, rep)) {
            this.pending = undefined
            this.countRep(first, events)
            this.countRep(rep, events)
            return
        }
        if (first) {
            this.pending = undefined
            this.reject('unconfirmed', rep.at, events)
        }
        const reason = this.consistency.evaluate(rep.range, rep.durationMs)
        if (reason) this.reject(reason, rep.at, events)
        else this.pending = rep
    }

    /** A first rep that no second rep followed within `repMs.max` was noise. */
    private expirePending(t: number, events: RepEvent[]): void {
        if (this.pending && t - this.pending.at > this.spec.repMs.max) {
            this.pending = undefined
            this.reject('unconfirmed', t, events)
        }
    }

    private reject(
        reason: RejectionReason,
        at: number,
        events: RepEvent[]
    ): void {
        this.rejected[reason] += 1
        events.push({ type: 'rejected', reason, at })
    }

    private countRep(rep: CameraRep, events: RepEvent[]): void {
        this.consistency.accept(rep.range, rep.durationMs)
        this.count += 1
        this.cameraReps += 1
        this.rangeSum.total += rep.range
        this.rangeSum.n += 1
        events.push({
            type: 'rep',
            count: this.count,
            at: rep.at,
            durationMs: rep.durationMs,
            range: rep.range,
        })
    }

    /** Within the inner half of the rest band (between rest level and the near threshold). */
    private isSettled(value: number): boolean {
        const near =
            this.spec.restSide === 'low'
                ? this.spec.thresholds.low
                : this.spec.thresholds.high
        // Beyond rest (away from the far side) always counts as settled: a baseline
        // that sits above the true rest is followed down instead of staying stuck.
        return this.spec.restSide === 'low'
            ? value <= Math.abs(near) * 0.5
            : value >= -Math.abs(near) * 0.5
    }

    private trackGap(t: number): void {
        if (this.lastVisibleAt !== undefined)
            this.longestGapInRep = Math.max(
                this.longestGapInRep,
                t - this.lastVisibleAt
            )
    }

    private setStatus(
        status: TrackingStatus,
        at: number,
        events: RepEvent[]
    ): void {
        if (this.status === status) return
        this.status = status
        events.push({ type: 'status', status, at })
    }

    private result(
        events: RepEvent[],
        value: number | null,
        raw: number | null,
        smoothedRaw: number | null
    ): FrameResult {
        return {
            events,
            count: this.count,
            status: this.status,
            value,
            raw,
            smoothedRaw,
            phase: this.counter.currentPhase,
        }
    }
}

/** Convenience for specs coming from places other than a stored template. */
export function countingSpec(
    signal: SignalSpec,
    thresholds: RepThresholds,
    restSide: RestSide,
    repMs: RepDurationRange
): CountingSpec {
    return { signal, thresholds, restSide, repMs }
}
