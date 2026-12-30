import { estimateNoise } from '../signals/noise'

/**
 * Automatic set start and stop (spec "자동 세트 시작·종료").
 *
 *   waiting ──ready pose held `readyHoldMs`──▶ countdown ──`countdownMs`──▶ active
 *      ▲                                          │ (left rest / out of frame
 *      └──────────────────────────────────────────┘  for more than `countdownGraceMs`)
 *   active ──target reached──▶ (targetReached event; keeps counting)
 *   active ──no rep and no movement for `idleStopMs` after ≥1 rep──▶ stopped(idle)
 *          (only `afterTargetIdleMs` once the target is reached)
 *
 * Reps beyond the target are counted: "목표보다 1~2회 더 함" is the evidence the weekly
 * rules need to raise a goal (trial #3, N1). `stopAtTarget` restores the old behaviour.
 *
 * Stillness (ready pose) is judged against a band that scales with the exercise
 * (threshold gap) and the measured sensor noise; movement while active is judged by
 * time spent outside the rest region, so a noisy camera cannot keep an idle set
 * running forever.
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
    | { readonly type: 'targetReached'; readonly at: number }
    | {
          readonly type: 'stopped'
          readonly reason: 'target' | 'idle' | 'manual'
          readonly at: number
      }

/** The window kept for `levelSpread` (rest noise is judged over up to 2 s). */
export const NOISE_WINDOW_MS = 2000

/** Quantile of |level − median| taken as the rest noise's tail. */
const TAIL_QUANTILE = 0.99

/** Rest noise of the signal level (signal units). */
export interface LevelSpread {
    /** 1.4826 × MAD: the bulk of the noise, as a Gaussian σ. */
    readonly sigma: number
    /** 99th percentile of |level − median|: how far rest noise reaches. */
    readonly tail: number
}

export interface ActivityOptions {
    readonly readyHoldMs: number
    readonly countdownMs: number
    /** Loss of tracking / rest tolerated during the countdown before it is cancelled. */
    readonly countdownGraceMs: number
    readonly idleStopMs: number
    /** Shorter idle stop once the target is reached (the user just stops moving). */
    readonly afterTargetIdleMs: number
    /** End the set the moment the target is reached instead of counting past it. */
    readonly stopAtTarget: boolean
    /** Ready-pose stillness band, as a fraction of the threshold gap (noise floor added). */
    readonly stillness: number
    /** Noise multiplier for the stillness band (σ estimated from first differences). */
    readonly stillNoiseFactor: number
    /** Share of the movement window outside the rest region that counts as moving. */
    readonly movementShare: number
    /** Window for movement detection while active. */
    readonly movementWindowMs: number
}

export const ACTIVITY_DEFAULTS: ActivityOptions = {
    readyHoldMs: 1000,
    countdownMs: 3000,
    countdownGraceMs: 300,
    idleStopMs: 6000,
    afterTargetIdleMs: 2500,
    stopAtTarget: false,
    stillness: 0.25,
    stillNoiseFactor: 5,
    movementShare: 0.2,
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

interface Remembered {
    readonly at: number
    readonly value: number
    readonly raw: number
}

export class SetActivityDetector {
    private readonly options: ActivityOptions
    private state: ActivityState = { kind: 'waiting' }
    private readonly window: Remembered[] = []
    private readonly rests: { at: number; atRest: boolean }[] = []
    private lastProgressAt = 0
    private lastReps = 0
    private targetAnnounced = false
    private countdownLostSince: number | undefined
    private noise = 0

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

    /** Sensor noise σ measured at the last ready pose (signal units). */
    get noiseEstimate(): number {
        return this.noise
    }

    /** Manual start (tap or first rep) skips the ready pose and countdown. */
    startNow(at: number, reps = 0): ActivityEvent {
        this.state = { kind: 'active', since: at }
        this.targetAnnounced = false
        this.lastProgressAt = at
        this.lastReps = reps
        return { type: 'started', at }
    }

    stopNow(at: number): ActivityEvent | null {
        if (this.state.kind === 'stopped') return null
        this.state = { kind: 'stopped', reason: 'manual', at }
        return { type: 'stopped', reason: 'manual', at }
    }

    /** Returns to waiting (e.g. the rest baseline was re-established). */
    rearm(): void {
        if (this.state.kind === 'countdown') this.state = { kind: 'waiting' }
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

    /** Median raw value of the most recent still window of at least `ms`, if any. */
    stillRestValue(now: number, ms: number): number | null {
        return this.stillRest(now, ms)?.restRaw ?? null
    }

    /**
     * The level's spread over the remembered window (up to `ms`) around its median.
     * `sigma` is 1.4826 × MAD: the bulk of the noise. A first-difference estimate is far
     * smaller on a smoothed signal (neighbouring samples move together), which made the
     * rest-noise guard read a noisy camera as quiet (trial #4, M8). `tail` is the 99th
     * percentile of |level − median|: how far the noise reaches, which is what crosses a
     * threshold. Height noise is not Gaussian (the torso length it is divided by
     * wanders), and the sets that invented reps in trial #5 measured anywhere from 1.4
     * to 4.6 σ: the bulk does not predict the excursions.
     */
    levelSpread(now: number, ms: number): LevelSpread {
        const values = this.window
            .filter((s) => s.at >= now - ms)
            .map((s) => s.value)
        if (values.length < 5) return { sigma: 0, tail: 0 }
        const sorted = values.toSorted((a, b) => a - b)
        const mid = sorted[sorted.length >> 1] as number
        const deviations = values
            .map((v) => Math.abs(v - mid))
            .toSorted((a, b) => a - b)
        return {
            sigma: 1.4826 * (deviations[deviations.length >> 1] as number),
            tail: deviations[
                Math.min(
                    deviations.length - 1,
                    Math.ceil(TAIL_QUANTILE * deviations.length) - 1
                )
            ] as number,
        }
    }

    /** The most recent still window of at least `ms`: its median raw value and noise σ. */
    stillRest(
        now: number,
        ms: number
    ): { restRaw: number; noise: number } | null {
        const held = this.heldStill(now, ms)
        if (held) this.noise = held.noise
        return held
    }

    private whileWaiting(sample: ActivitySample): ActivityEvent[] {
        if (sample.value === null || !sample.atRest) return []
        const held = this.heldStill(sample.at, this.options.readyHoldMs)
        if (!held) return []
        this.noise = held.noise
        const startsAt = sample.at + this.options.countdownMs
        this.state = { kind: 'countdown', startsAt }
        this.countdownLostSince = undefined
        return [
            { type: 'ready', at: sample.at, startsAt, restValue: held.restRaw },
        ]
    }

    private whileCountingDown(
        sample: ActivitySample,
        startsAt: number
    ): ActivityEvent[] {
        if (sample.value === null || !sample.atRest) {
            this.countdownLostSince ??= sample.at
            if (
                sample.at - this.countdownLostSince >
                this.options.countdownGraceMs
            ) {
                this.state = { kind: 'waiting' }
                return [{ type: 'countdownCancelled', at: sample.at }]
            }
            return []
        }
        this.countdownLostSince = undefined
        if (sample.at < startsAt) return []
        this.state = { kind: 'active', since: startsAt }
        this.targetAnnounced = false
        this.lastProgressAt = sample.at
        this.lastReps = sample.reps
        return [{ type: 'started', at: startsAt }]
    }

    private whileActive(sample: ActivitySample): ActivityEvent[] {
        if (sample.reps !== this.lastReps) {
            this.lastReps = sample.reps
            this.lastProgressAt = sample.at
        }
        const events: ActivityEvent[] = []
        const reached =
            this.targetReps !== undefined && sample.reps >= this.targetReps
        if (reached && !this.targetAnnounced) {
            this.targetAnnounced = true
            if (this.options.stopAtTarget)
                return [this.stop('target', sample.at)]
            events.push({ type: 'targetReached', at: sample.at })
        }
        if (this.isMoving(sample.at)) this.lastProgressAt = sample.at
        const idleMs = this.targetAnnounced
            ? this.options.afterTargetIdleMs
            : this.options.idleStopMs
        if (sample.reps > 0 && sample.at - this.lastProgressAt >= idleMs) {
            events.push(this.stop('idle', sample.at))
        }
        return events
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
        this.rests.push({
            at: sample.at,
            atRest: sample.value !== null && sample.atRest,
        })
        const horizon = Math.max(
            this.options.readyHoldMs,
            this.options.movementWindowMs,
            NOISE_WINDOW_MS
        )
        while (
            this.window.length > 0 &&
            (this.window[0] as Remembered).at < sample.at - horizon
        )
            this.window.shift()
        while (
            this.rests.length > 0 &&
            (this.rests[0] as { at: number }).at < sample.at - horizon
        )
            this.rests.shift()
    }

    private heldStill(
        now: number,
        ms: number
    ): { restRaw: number; noise: number } | null {
        const recent = this.window.filter((s) => s.at >= now - ms)
        if (recent.length < 3 || now - (recent[0] as Remembered).at < ms * 0.9)
            return null
        const values = recent.map((s) => s.value)
        const noise = estimateNoise(values)
        const band = Math.max(
            this.options.stillness * this.thresholdGap,
            Math.min(
                this.options.stillNoiseFactor * noise,
                0.5 * this.thresholdGap
            )
        )
        if (spread(values) > band) return null
        const raws = recent.map((s) => s.raw).toSorted((a, b) => a - b)
        return { restRaw: raws[Math.floor(raws.length / 2)] as number, noise }
    }

    private isMoving(now: number): boolean {
        // Moving = the signal spends a meaningful share of the window outside the rest
        // region. Sensor noise at rest rarely crosses the near threshold, while any real
        // attempt (even a partial rep) does — robust to noisy cameras (M4).
        const recent = this.rests.filter(
            (s) => s.at >= now - this.options.movementWindowMs
        )
        if (recent.length < 2) return false
        const away = recent.filter((s) => !s.atRest).length
        return away / recent.length > this.options.movementShare
    }
}

function spread(values: readonly number[]): number {
    return Math.max(...values) - Math.min(...values)
}
