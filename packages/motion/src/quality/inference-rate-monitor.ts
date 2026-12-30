/**
 * The 10 Hz gate (spec "10Hz 게이트 동작").
 *
 * * Measures real inferences per second over a sliding window (2 s).
 * * Below `targetHz` for `sustainMs` (3 s) → `degraded`: lower the input resolution and
 *   hide the skeleton overlay.
 * * Still below for another `sustainMs` → `fallback`: announce "카메라 카운트가
 *   불안정해요" and switch to tap counting (logs record `countedBy: 'manual'`).
 * * Starting the camera is not slowness: until the first inference arrives nothing is
 *   judged, for up to `startupMs`. A camera that is still silent then has failed and goes
 *   straight to `fallback`. `pause` returns to this state while the camera is known to be
 *   off (the app is in the background, or the camera is being restarted).
 * * Recovery to `normal` requires `recoveryHz` (above target) for `sustainMs` —
 *   hysteresis so the level does not flap. `fallback` is sticky until `rearm`.
 */
export type RateLevel = 'normal' | 'degraded' | 'fallback'

export interface RateMonitorOptions {
    readonly targetHz: number
    readonly recoveryHz: number
    readonly windowMs: number
    readonly sustainMs: number
    /** How long a camera may take to deliver its first inference. */
    readonly startupMs: number
}

export const RATE_MONITOR_DEFAULTS: RateMonitorOptions = {
    targetHz: 10,
    recoveryHz: 12,
    windowMs: 2000,
    sustainMs: 3000,
    startupMs: 12_000,
}

export interface RateTransition {
    readonly from: RateLevel
    readonly to: RateLevel
    readonly at: number
    readonly hz: number
}

export class InferenceRateMonitor {
    private readonly options: RateMonitorOptions
    private readonly stamps: number[] = []
    private level: RateLevel = 'normal'
    private belowSince: number | undefined
    private aboveSince: number | undefined
    private firstAt: number | undefined
    /** An inference has arrived since the camera (re)started. */
    private streaming = false
    private lastAt: number | undefined
    /** Intervals between consecutive inferences, for the average rate. */
    private intervals = 0
    private streamedMs = 0

    constructor(options: Partial<RateMonitorOptions> = {}) {
        this.options = { ...RATE_MONITOR_DEFAULTS, ...options }
        if (this.options.recoveryHz < this.options.targetHz) {
            throw new RangeError('recoveryHz must be at least targetHz')
        }
    }

    get currentLevel(): RateLevel {
        return this.level
    }

    /** Records one completed inference; returns a transition when the level changes. */
    record(timestampMs: number): RateTransition | null {
        this.stamps.push(timestampMs)
        if (this.streaming && this.lastAt !== undefined) {
            this.intervals += 1
            this.streamedMs += timestampMs - this.lastAt
        } else {
            // The window to judge starts with the first inference, not with the camera.
            this.streaming = true
            this.firstAt = timestampMs
        }
        this.lastAt = timestampMs
        return this.evaluate(timestampMs)
    }

    /**
     * Re-evaluates without a new inference — call on a timer from the moment the
     * camera starts, because a stalled camera produces no `record` calls at all.
     */
    evaluate(now: number): RateTransition | null {
        // The first evaluation arms the monitor, so a camera that never delivers a
        // single frame is still detected (M7).
        this.firstAt ??= now
        if (!this.streaming) {
            if (
                this.level === 'fallback' ||
                now - this.firstAt < this.options.startupMs
            )
                return null
            return this.transition('fallback', now, 0, false)
        }
        this.prune(now)
        const hz = this.hz(now)
        // Not enough history yet to judge the rate.
        if (now - this.firstAt < this.options.windowMs) return null
        const { targetHz, recoveryHz, sustainMs } = this.options

        if (hz < targetHz) {
            this.aboveSince = undefined
            this.belowSince ??= now
            if (now - this.belowSince >= sustainMs) {
                if (this.level === 'normal')
                    return this.transition('degraded', now, hz, true)
                if (this.level === 'degraded')
                    return this.transition('fallback', now, hz, true)
            }
            return null
        }
        this.belowSince = undefined
        if (this.level === 'degraded' && hz >= recoveryHz) {
            this.aboveSince ??= now
            if (now - this.aboveSince >= sustainMs)
                return this.transition('normal', now, hz, false)
        } else {
            this.aboveSince = undefined
        }
        return null
    }

    /** Inferences per second over the window ending at `now`. */
    hz(now: number): number {
        this.prune(now)
        return (this.stamps.length * 1000) / this.options.windowMs
    }

    /** Mean rate over the whole set, camera gaps left out (stored as `SetLog.avgHz`). */
    averageHz(): number | undefined {
        if (this.intervals === 0 || this.streamedMs <= 0) return undefined
        return (this.intervals * 1000) / this.streamedMs
    }

    /**
     * The camera is known to be off for now: judge again from its next first frame.
     * Keeps the level and the set's average.
     */
    pause(): void {
        this.stamps.length = 0
        this.belowSince = undefined
        this.aboveSince = undefined
        this.firstAt = undefined
        this.streaming = false
    }

    /** A new set: measures from scratch. A `fallback` stays until `rearm`. */
    reset(): void {
        this.pause()
        this.lastAt = undefined
        this.intervals = 0
        this.streamedMs = 0
        if (this.level !== 'fallback') this.level = 'normal'
    }

    /** Gives the camera another chance after a fallback. */
    rearm(): void {
        this.level = 'normal'
        this.reset()
    }

    private transition(
        to: RateLevel,
        at: number,
        hz: number,
        restartBelow: boolean
    ): RateTransition {
        const from = this.level
        this.level = to
        this.belowSince = restartBelow ? at : undefined
        this.aboveSince = undefined
        return { from, to, at, hz }
    }

    private prune(now: number): void {
        const cutoff = now - this.options.windowMs
        while (this.stamps.length > 0 && (this.stamps[0] as number) <= cutoff)
            this.stamps.shift()
    }
}
