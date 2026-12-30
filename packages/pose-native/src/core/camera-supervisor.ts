import type { PoseSourceStatus } from '@yo/application'

/** What the camera view renders. */
export interface CameraPlan {
    /** VisionCamera's `isActive`. */
    readonly active: boolean
    /** Changes when the camera must be built again (a new capture session). */
    readonly generation: number
    readonly status: PoseSourceStatus
    /** Restarts since the camera last ran well. */
    readonly attempts: number
}

export interface SupervisorOptions {
    /** A camera (or its first inference) that takes longer has failed to start. */
    readonly startTimeoutMs: number
    /** Analysing without a single inference for this long means the stream froze. */
    readonly stallMs: number
    /** Waits before each restart; when they run out the camera has failed. */
    readonly backoffMs: readonly number[]
    /** Running this long without trouble makes the next problem a new one. */
    readonly healthyMs: number
}

export const SUPERVISOR_DEFAULTS: SupervisorOptions = {
    startTimeoutMs: 6000,
    stallMs: 3000,
    backoffMs: [300, 1000, 2000, 4000],
    healthyMs: 5000,
}

/** Frames already on their way when a session is interrupted. */
const LATE_FRAME_MS = 500

type Mode =
    | { readonly kind: 'off' }
    | { readonly kind: 'starting'; readonly since: number }
    | { readonly kind: 'running'; readonly since: number }
    | { readonly kind: 'waiting'; readonly until: number }
    | { readonly kind: 'interrupted'; readonly since: number }
    | { readonly kind: 'failed' }

/**
 * Keeps the camera running for as long as the app wants it. The library reports what
 * happens to the capture session, but does not bring it back: a runtime error ends the
 * session, and a frozen stream says nothing at all. This turns both into a restart, with
 * growing pauses, and only gives up when restarting does not help.
 *
 * Time comes in with every call, and nothing here touches React Native, so every failure
 * is reproduced in unit tests (`camera-supervisor.test.ts`).
 */
export class CameraSupervisor {
    private readonly options: SupervisorOptions
    private mode: Mode = { kind: 'off' }
    private wanted = false
    private foreground = true
    private analysing = false
    private analysingSince = 0
    private lastFrameAt: number | undefined
    private attempts = 0
    private generation = 0
    private plan: CameraPlan = {
        active: false,
        generation: 0,
        status: 'suspended',
        attempts: 0,
    }
    private readonly listeners = new Set<() => void>()

    constructor(options: Partial<SupervisorOptions> = {}) {
        this.options = { ...SUPERVISOR_DEFAULTS, ...options }
    }

    /** Stable snapshot for `useSyncExternalStore`. */
    readonly getPlan = (): CameraPlan => this.plan

    readonly subscribe = (listener: () => void): (() => void) => {
        this.listeners.add(listener)
        return () => {
            this.listeners.delete(listener)
        }
    }

    /** The app needs the camera (now, or soon enough to keep it open). */
    setWanted(wanted: boolean, now: number): void {
        if (this.wanted === wanted) return
        this.wanted = wanted
        this.attempts = 0
        this.settle(now)
    }

    /** iOS and Android take the camera away from an app in the background. */
    setForeground(foreground: boolean, now: number): void {
        if (this.foreground === foreground) return
        this.foreground = foreground
        // Coming back is a fresh start: a failure behind the lock screen proves nothing.
        if (foreground) this.attempts = 0
        this.settle(now)
    }

    /** Whether inferences are expected (a pose source is started). */
    setAnalysing(analysing: boolean, now: number): void {
        if (this.analysing === analysing) return
        this.analysing = analysing
        this.analysingSince = now
        this.lastFrameAt = undefined
        this.publish()
    }

    onStarted(now: number): void {
        if (this.mode.kind !== 'starting' && this.mode.kind !== 'interrupted')
            return
        this.mode = { kind: 'running', since: now }
        this.analysingSince = now
        this.publish()
    }

    /** One inference arrived (with or without a person in it). */
    onFrame(now: number): void {
        const { mode } = this
        // Late frames of a session that is being replaced, or was just interrupted.
        if (
            mode.kind === 'off' ||
            mode.kind === 'waiting' ||
            mode.kind === 'failed' ||
            (mode.kind === 'interrupted' && now - mode.since < LATE_FRAME_MS)
        )
            return
        this.lastFrameAt = now
        // A frame is better proof than any lifecycle event.
        if (mode.kind !== 'running') this.mode = { kind: 'running', since: now }
        this.publish()
    }

    /** The session reported an error; it does not run on after one. */
    onError(now: number): void {
        if (this.mode.kind === 'starting' || this.mode.kind === 'running')
            this.restart(now)
    }

    /** Another app or the system took the camera; the session resumes by itself. */
    onInterrupted(now: number): void {
        if (this.mode.kind === 'off') return
        this.mode = { kind: 'interrupted', since: now }
        this.publish()
    }

    onInterruptionEnded(now: number): void {
        if (this.mode.kind !== 'interrupted') return
        this.attempts = 0
        this.lastFrameAt = undefined
        this.mode = { kind: 'starting', since: now }
        this.publish()
    }

    /** The user asks to try the camera again after it failed. */
    retry(now: number): void {
        this.attempts = 0
        if (this.mode.kind !== 'failed') return
        this.mode = { kind: 'off' }
        this.generation += 1
        this.settle(now)
    }

    /** Applies everything that depends on time; call a few times a second. */
    tick(now: number): void {
        const { startTimeoutMs, stallMs, healthyMs } = this.options
        switch (this.mode.kind) {
            case 'starting':
                if (now - this.mode.since >= startTimeoutMs) this.restart(now)
                return
            case 'running': {
                if (this.analysing) {
                    const last = Math.max(
                        this.lastFrameAt ?? 0,
                        this.analysingSince,
                        this.mode.since
                    )
                    // The first inference also loads the model: allow it the start time.
                    const limit =
                        this.lastFrameAt === undefined
                            ? startTimeoutMs
                            : stallMs
                    if (now - last >= limit) {
                        this.restart(now)
                        return
                    }
                }
                if (
                    this.attempts > 0 &&
                    now - this.mode.since >= healthyMs &&
                    (!this.analysing || this.lastFrameAt !== undefined)
                ) {
                    this.attempts = 0
                    this.publish()
                }
                return
            }
            case 'waiting':
                if (now >= this.mode.until) {
                    this.mode = { kind: 'starting', since: now }
                    this.publish()
                }
                return
            case 'off':
            case 'interrupted':
            case 'failed':
                return
        }
    }

    private settle(now: number): void {
        const on = this.wanted && this.foreground
        if (!on) this.mode = { kind: 'off' }
        else if (this.mode.kind === 'off')
            this.mode = { kind: 'starting', since: now }
        this.publish()
    }

    private restart(now: number): void {
        const wait = this.options.backoffMs[this.attempts]
        this.attempts += 1
        this.generation += 1
        this.lastFrameAt = undefined
        this.mode =
            wait === undefined
                ? { kind: 'failed' }
                : { kind: 'waiting', until: now + wait }
        this.publish()
    }

    private status(): PoseSourceStatus {
        switch (this.mode.kind) {
            case 'off':
            case 'interrupted':
                return 'suspended'
            case 'waiting':
                return 'recovering'
            case 'failed':
                return 'failed'
            case 'starting':
                return this.attempts > 0 ? 'recovering' : 'starting'
            case 'running':
                if (!this.analysing || this.lastFrameAt !== undefined)
                    return 'streaming'
                return this.attempts > 0 ? 'recovering' : 'starting'
        }
    }

    private publish(): void {
        const next: CameraPlan = {
            // An interrupted session stays active: the system resumes it.
            active:
                this.mode.kind === 'starting' ||
                this.mode.kind === 'running' ||
                this.mode.kind === 'interrupted',
            generation: this.generation,
            status: this.status(),
            attempts: this.attempts,
        }
        const p = this.plan
        if (
            p.active === next.active &&
            p.generation === next.generation &&
            p.status === next.status &&
            p.attempts === next.attempts
        )
            return
        this.plan = next
        for (const listener of Array.from(this.listeners)) listener()
    }
}
