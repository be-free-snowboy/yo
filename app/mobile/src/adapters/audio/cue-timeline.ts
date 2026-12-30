import type { ScheduledCue, VoiceCue } from '@yo/coach'

/** The platform timer, injected so the timeline is testable with fake time. */
export interface Timer {
    now(): number
    setTimeout(run: () => void, ms: number): unknown
    clearTimeout(handle: unknown): void
}

export const systemTimer: Timer = {
    now: () => Date.now(),
    setTimeout: (run, ms) => setTimeout(run, ms),
    clearTimeout: (handle) =>
        clearTimeout(handle as ReturnType<typeof setTimeout>),
}

/**
 * Fires scheduled cues at their absolute instants (the planner computes them from
 * deadlines; invariant 6). A cue found more than `staleMs` late — the app was suspended
 * past it — is dropped: "10초 남았어요" said 40 seconds late would be wrong.
 */
export class CueTimeline {
    private pending: ScheduledCue[] = []
    private handle: unknown

    constructor(
        private readonly fire: (cue: VoiceCue) => void,
        private readonly timer: Timer = systemTimer,
        private readonly staleMs = 1500
    ) {}

    get size(): number {
        return this.pending.length
    }

    add(cues: readonly ScheduledCue[]): void {
        this.pending = [...this.pending, ...cues].toSorted(
            (a, b) => a.at - b.at
        )
        this.arm()
    }

    clear(): void {
        this.pending = []
        this.disarm()
    }

    private arm(): void {
        this.disarm()
        const first = this.pending[0]
        if (!first) return
        const wait = Math.max(0, first.at - this.timer.now())
        this.handle = this.timer.setTimeout(() => this.flush(), wait)
    }

    private flush(): void {
        this.handle = undefined
        const now = this.timer.now()
        while (this.pending[0] && this.pending[0].at <= now) {
            const due = this.pending.shift()
            if (due && now - due.at <= this.staleMs) this.fire(due.cue)
        }
        this.arm()
    }

    private disarm(): void {
        if (this.handle !== undefined) this.timer.clearTimeout(this.handle)
        this.handle = undefined
    }
}
