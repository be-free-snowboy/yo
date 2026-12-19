/**
 * Automatic set start and stop (spec "자동 세트 시작·종료").
 *
 *   waiting ──ready pose held `readyHoldMs`──▶ countdown ──`countdownMs`──▶ active
 *      ▲                                          │ (left rest / out of frame)
 *      └──────────────────────────────────────────┘
 *   active ──target reached──▶ stopped(target)
 *   active ──no rep and no movement for `idleStopMs` after ≥1 rep──▶ stopped(idle)
 *
 * "Ready pose" = body tracked, signal inside the rest region and still (its spread over
 * the hold window below `stillness` × threshold gap).
 */
export type ActivityState =
    | { readonly kind: 'waiting' }
    | { readonly kind: 'countdown'; readonly startsAt: number }
    | { readonly kind: 'active'; readonly since: number }
    | {
          readonly kind: 'stopped'
          readonly reason: 'target' | 'idle' | 'manual'
          readonly at: number
      }

export type ActivityEvent =
    | {
          readonly type: 'ready'
          readonly at: number
          readonly startsAt: number
          readonly restValue: number
      }
    | { readonly type: 'countdownCancelled'; readonly at: number }
    | { readonly type: 'started'; readonly at: number }
    | {
          readonly type: 'stopped'
          readonly reason: 'target' | 'idle' | 'manual'
          readonly at: number
      }

export interface ActivityOptions {
    readonly readyHoldMs: number
    readonly countdownMs: number
    readonly idleStopMs: number
    /** Allowed spread while "still", as a fraction of the threshold gap. */
    readonly stillness: number
    /** Window for movement detection while active. */
    readonly movementWindowMs: number
}

export const ACTIVITY_DEFAULTS: ActivityOptions = {
    readyHoldMs: 1000,
    countdownMs: 3000,
    idleStopMs: 6000,
    stillness: 0.25,
    movementWindowMs: 1000,
}

export interface ActivitySample {
    readonly at: number
    /** Filtered signal (baseline-relative for height signals); null when not tracked. */
    readonly value: number | null
    /** Raw absolute value, used to calibrate the rest baseline at the ready moment. */
    readonly raw: number | null
    readonly atRest: boolean
    readonly reps: number
}

export class SetActivityDetector {
    private readonly options: ActivityOptions
    private state: ActivityState = { kind: 'waiting' }
    private readonly window: { at: number; value: number; raw: number }[] = []
    private lastProgressAt = 0
    private lastReps = 0

    constructor(
        private readonly thresholdGap: number,
        private readonly targetReps: number | undefined,
        options: Partial<ActivityOptions> = {}
    ) {
        this.options = { ...ACTIVITY_DEFAULTS, ...options }
        if (!(thresholdGap > 0))
            throw new RangeError('thresholdGap must be positive')
    }

    get current(): ActivityState {
        return this.state
    }

    /** Manual start (tap) skips the ready pose and countdown. */
    startNow(at: number): ActivityEvent {
        this.state = { kind: 'active', since: at }
        this.lastProgressAt = at
        return { type: 'started', at }
    }

    stopNow(at: number): ActivityEvent | null {
        if (this.state.kind === 'stopped') return null
        this.state = { kind: 'stopped', reason: 'manual', at }
        return { type: 'stopped', reason: 'manual', at }
    }

    update(sample: ActivitySample): ActivityEvent[] {
        this.remember(sample)
        switch (this.state.kind) {
            case 'waiting':
                return this.whileWaiting(sample)
            case 'countdown':
                return this.whileCountingDown(sample, this.state.startsAt)
            case 'active':
                return this.whileActive(sample)
            case 'stopped':
                return []
        }
    }

    private whileWaiting(sample: ActivitySample): ActivityEvent[] {
        if (sample.value === null || !sample.atRest) return []
        const held = this.heldStill(sample.at, this.options.readyHoldMs)
        if (!held) return []
        const startsAt = sample.at + this.options.countdownMs
        this.state = { kind: 'countdown', startsAt }
        return [
            { type: 'ready', at: sample.at, startsAt, restValue: held.restRaw },
        ]
    }

    private whileCountingDown(
        sample: ActivitySample,
        startsAt: number
    ): ActivityEvent[] {
        if (sample.value === null || !sample.atRest) {
            this.state = { kind: 'waiting' }
            return [{ type: 'countdownCancelled', at: sample.at }]
        }
        if (sample.at < startsAt) return []
        this.state = { kind: 'active', since: startsAt }
        this.lastProgressAt = sample.at
        this.lastReps = sample.reps
        return [{ type: 'started', at: startsAt }]
    }

    private whileActive(sample: ActivitySample): ActivityEvent[] {
        if (sample.reps !== this.lastReps) {
            this.lastReps = sample.reps
            this.lastProgressAt = sample.at
        }
        if (this.targetReps !== undefined && sample.reps >= this.targetReps) {
            return [this.stop('target', sample.at)]
        }
        if (this.isMoving(sample.at)) this.lastProgressAt = sample.at
        if (
            sample.reps > 0 &&
            sample.at - this.lastProgressAt >= this.options.idleStopMs
        ) {
            return [this.stop('idle', sample.at)]
        }
        return []
    }

    private stop(reason: 'target' | 'idle', at: number): ActivityEvent {
        this.state = { kind: 'stopped', reason, at }
        return { type: 'stopped', reason, at }
    }

    private remember(sample: ActivitySample): void {
        if (sample.value !== null && sample.raw !== null) {
            this.window.push({
                at: sample.at,
                value: sample.value,
                raw: sample.raw,
            })
        }
        const horizon = Math.max(
            this.options.readyHoldMs,
            this.options.movementWindowMs
        )
        while (
            this.window.length > 0 &&
            (this.window[0] as { at: number }).at < sample.at - horizon
        )
            this.window.shift()
    }

    /** Samples covering at least `ms`, all within the stillness band → median raw value. */
    private heldStill(now: number, ms: number): { restRaw: number } | null {
        const recent = this.window.filter((s) => s.at >= now - ms)
        if (
            recent.length < 3 ||
            now - (recent[0] as { at: number }).at < ms * 0.9
        )
            return null
        if (
            this.spread(recent.map((s) => s.value)) >
            this.options.stillness * this.thresholdGap
        )
            return null
        const raws = recent.map((s) => s.raw).toSorted((a, b) => a - b)
        return { restRaw: raws[Math.floor(raws.length / 2)] as number }
    }

    private isMoving(now: number): boolean {
        const recent = this.window.filter(
            (s) => s.at >= now - this.options.movementWindowMs
        )
        return (
            recent.length >= 2 &&
            this.spread(recent.map((s) => s.value)) >
                this.options.stillness * this.thresholdGap
        )
    }

    private spread(values: number[]): number {
        return Math.max(...values) - Math.min(...values)
    }
}
