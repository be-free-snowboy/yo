/**
 * The 10 Hz gate (spec "10Hz 게이트 동작").
 *
 * * Measures real inferences per second over a sliding window (2 s).
 * * Below `targetHz` for `sustainMs` (3 s) → `degraded`: lower the input resolution and
 *   hide the skeleton overlay.
 * * Still below for another `sustainMs` → `fallback`: announce "카메라 카운트가
 *   불안정해요" and switch to tap counting (logs record `countedBy: 'manual'`).
 * * Recovery to `normal` requires `recoveryHz` (above target) for `sustainMs` —
 *   hysteresis so the level does not flap. `fallback` is sticky for the set.
 */
export type RateLevel = 'normal' | 'degraded' | 'fallback'

export interface RateMonitorOptions {
    readonly targetHz: number
    readonly recoveryHz: number
    readonly windowMs: number
    readonly sustainMs: number
}

export const RATE_MONITOR_DEFAULTS: RateMonitorOptions = {
    targetHz: 10,
    recoveryHz: 12,
    windowMs: 2000,
    sustainMs: 3000,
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
    private firstFrameAt: number | undefined
    private lastAt: number | undefined
    private total = 0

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
        this.total += 1
        this.firstAt ??= timestampMs
        this.firstFrameAt ??= timestampMs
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

    /** Mean rate over the whole set (stored as `SetLog.avgHz`). */
    averageHz(): number | undefined {
        if (
            this.firstFrameAt === undefined ||
            this.lastAt === undefined ||
            this.lastAt === this.firstFrameAt
        )
            return undefined
        return ((this.total - 1) * 1000) / (this.lastAt - this.firstFrameAt)
    }

    /** Pause during rest phases (inference is stopped to save heat), resume after. */
    reset(): void {
        this.stamps.length = 0
        this.belowSince = undefined
        this.aboveSince = undefined
        this.firstAt = undefined
        this.firstFrameAt = undefined
        this.lastAt = undefined
        this.total = 0
        if (this.level !== 'fallback') this.level = 'normal'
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
