import type { CountedBy } from '@yo/domain'
import type { PoseFrame } from '../pose/pose-frame'
import {
    SetActivityDetector,
    type ActivityEvent,
    type ActivityOptions,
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

export interface CameraSetOptions {
    readonly counting: Partial<RepCountingOptions>
    readonly activity: Partial<ActivityOptions>
    readonly rate: Partial<RateMonitorOptions>
    /** Start the set on the first valid rep even without the ready pose. */
    readonly startOnFirstRep: boolean
}

const DEFAULTS: CameraSetOptions = {
    counting: {},
    activity: {},
    rate: {},
    startOnFirstRep: true,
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
 * counts reps, starts the set from the ready pose, stops it at the target or when the
 * user goes idle, and watches the inference rate (10 Hz gate). Feed it every pose
 * frame; it emits ordered events for the workout engine and the voice planner.
 */
export class CameraSetTracker {
    private readonly options: CameraSetOptions
    private readonly counting: RepCountingSession
    private readonly activity: SetActivityDetector
    private readonly rate: InferenceRateMonitor
    private startedAt: number | undefined
    private stoppedAt: number | undefined

    constructor(
        spec: CountingSpec,
        private readonly targetReps: number | undefined,
        options: Partial<CameraSetOptions> = {}
    ) {
        this.options = { ...DEFAULTS, ...options }
        this.counting = new RepCountingSession(spec, this.options.counting)
        const gap = spec.thresholds.high - spec.thresholds.low
        this.activity = new SetActivityDetector(
            gap,
            targetReps,
            this.options.activity
        )
        this.rate = new InferenceRateMonitor(this.options.rate)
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

    get count(): number {
        return this.counting.snapshot().count
    }

    ingest(frame: PoseFrame): TrackerEvent[] {
        const events: TrackerEvent[] = []
        const t = frame.timestampMs
        const rate = this.rate.record(t)
        if (rate) events.push({ type: 'rate', ...rate })
        if (this.isStopped) return events

        const result = this.counting.ingest(frame)
        const beforeStart = this.activity.current.kind !== 'active'
        for (const e of result.events) {
            // Reps completed before the set started do not count, unless the user simply
            // started moving (no ready pose): then the set starts with that rep.
            if (e.type === 'rep' && beforeStart) {
                if (
                    !this.options.startOnFirstRep ||
                    this.activity.current.kind === 'countdown'
                ) {
                    continue
                }
                const started = this.activity.startNow(t - e.durationMs)
                this.startedAt = started.at
                events.push(started)
            }
            events.push(e)
        }

        const calibrated = this.counting.isCalibrated
        const sample = {
            at: t,
            // Before the height baseline exists, judge stillness on the raw value and
            // assume the user is at rest (instructed to start on the floor).
            value: calibrated ? result.value : result.raw,
            raw: result.raw,
            atRest: calibrated
                ? result.value !== null &&
                  this.counting.isRestValue(result.value)
                : result.raw !== null,
            reps: result.count,
        }
        for (const e of this.activity.update(sample)) {
            if (
                e.type === 'ready' &&
                this.counting.usesBaseline &&
                !calibrated
            ) {
                this.counting.calibrateBaseline(e.restValue)
            }
            if (e.type === 'started') this.startedAt = e.at
            if (e.type === 'stopped') this.stoppedAt = e.at
            events.push(e)
        }
        return events
    }

    /** Re-checks the inference rate when no frames arrive (camera stalled). */
    tick(now: number): TrackerEvent[] {
        const rate = this.rate.evaluate(now)
        return rate ? [{ type: 'rate', ...rate }] : []
    }

    adjust(delta: 1 | -1, at: number): TrackerEvent[] {
        const e = this.counting.adjust(delta, at)
        if (!e) return []
        const events: TrackerEvent[] = [e]
        if (
            this.targetReps !== undefined &&
            this.isActive &&
            e.count >= this.targetReps
        ) {
            const stop = this.activity.stopNow(at)
            if (stop) {
                this.stoppedAt = at
                events.push(stop)
            }
        }
        return events
    }

    start(at: number): TrackerEvent[] {
        if (this.activity.current.kind === 'active') return []
        const e = this.activity.startNow(at)
        this.startedAt = at
        return [e]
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
            achieved: snap.count,
            corrections: snap.corrections,
            countedBy:
                this.rate.currentLevel === 'fallback' ? 'manual' : 'camera',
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
}
