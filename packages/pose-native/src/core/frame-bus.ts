import type { PoseSourceStatus } from '@yo/application'
import type { PoseFrame } from '@yo/motion'
import { issueFromStatus, type PoseIssue } from './pose-issue'
import { toPoseFrame, type RejectReason } from './to-pose-frame'

/** What the camera view reads to decide whether to run (`isActive`) and what to show. */
export interface PoseBusSnapshot {
    /** A source is started: the camera and inference should run. */
    readonly running: boolean
    /**
     * Increments on every start and stop. The camera view tags each native result
     * with the session it was captured in, so a result still in flight when the
     * source stops is dropped instead of reaching the next set.
     */
    readonly session: number
    /** Why frames cannot flow right now, if known. */
    readonly issue: PoseIssue | null
}

/** Running totals for diagnostics screens and tests. */
export interface PoseBusStats {
    readonly delivered: number
    readonly rejected: number
    readonly stale: number
    readonly outOfOrder: number
    readonly lastRejectReason: RejectReason | null
    /** Middle and slow-end inference time of the latest frames, ms. */
    readonly inferenceP50: number | null
    readonly inferenceP95: number | null
}

/** Frames whose inference time is kept for `PoseBusStats`. */
const TIMED_FRAMES = 300

export type PublishOutcome =
    | 'delivered'
    | 'stale'
    | 'outOfOrder'
    | 'issue'
    | 'skipped'
    | 'rejected'

type FrameListener = (frame: PoseFrame) => void

/**
 * The one channel between the native camera (producer: `PoseCameraView`) and the
 * application (consumer: a started `PoseSource`). It has at most one subscriber:
 * starting a second source detaches the first, so frames never fan out to a stale
 * consumer. Frames published while no source is started, or tagged with an older
 * session, are dropped. Free of React Native so its rules are unit-tested.
 */
export class PoseFrameBus {
    private snapshot: PoseBusSnapshot = {
        running: false,
        session: 0,
        issue: null,
    }
    private owner: object | undefined
    private onFrame: FrameListener | undefined
    private onStatus: ((status: PoseSourceStatus) => void) | undefined
    private status: PoseSourceStatus = 'suspended'
    private readonly watchers = new Set<FrameListener>()
    private readonly inferenceMs: number[] = []
    private lastTimestampMs = Number.NEGATIVE_INFINITY
    private readonly listeners = new Set<() => void>()
    private counters: PoseBusStats = {
        delivered: 0,
        rejected: 0,
        stale: 0,
        outOfOrder: 0,
        lastRejectReason: null,
        inferenceP50: null,
        inferenceP95: null,
    }

    /** Stable, immutable snapshot (suitable for `useSyncExternalStore`). */
    readonly getSnapshot = (): PoseBusSnapshot => this.snapshot

    /** Subscribes to snapshot changes; returns the unsubscribe function. */
    readonly subscribe = (listener: () => void): (() => void) => {
        this.listeners.add(listener)
        return () => {
            this.listeners.delete(listener)
        }
    }

    get stats(): PoseBusStats {
        if (this.inferenceMs.length === 0) return this.counters
        const sorted = this.inferenceMs.toSorted((a, b) => a - b)
        const at = (q: number) =>
            sorted[Math.floor(q * (sorted.length - 1))] ?? null
        return {
            ...this.counters,
            inferenceP50: at(0.5),
            inferenceP95: at(0.95),
        }
    }

    /**
     * Sees every delivered frame without being the consumer: the skeleton drawn over the
     * preview. Watchers never start the camera and never delay the count.
     */
    readonly watchFrames = (listener: FrameListener): (() => void) => {
        this.watchers.add(listener)
        return () => {
            this.watchers.delete(listener)
        }
    }

    /** The camera's state, from its supervisor; told to the source's consumer. */
    reportStatus(status: PoseSourceStatus): void {
        if (this.status === status) return
        this.status = status
        this.onStatus?.(status)
    }

    isAttached(owner: object): boolean {
        return this.owner === owner
    }

    /** Makes `owner` the only subscriber (replacing any other) and starts a session. */
    attach(
        owner: object,
        onFrame: FrameListener,
        onStatus?: (status: PoseSourceStatus) => void
    ): void {
        this.owner = owner
        this.onFrame = onFrame
        this.onStatus = onStatus
        this.lastTimestampMs = Number.NEGATIVE_INFINITY
        this.update({ running: true, session: this.snapshot.session + 1 })
        onStatus?.(this.status)
    }

    /** Ends the session if `owner` is the subscriber; returns whether it was. */
    detach(owner: object): boolean {
        if (this.owner !== owner) return false
        this.owner = undefined
        this.onFrame = undefined
        this.onStatus = undefined
        this.update({ running: false, session: this.snapshot.session + 1 })
        return true
    }

    /**
     * Delivers one native result captured during `session`. Never throws on bad
     * input; exceptions thrown by the subscriber itself propagate (they are bugs).
     */
    publish(raw: unknown, session: number): PublishOutcome {
        const onFrame = this.onFrame
        if (!onFrame || session !== this.snapshot.session) {
            this.count({ stale: this.counters.stale + 1 })
            return 'stale'
        }
        const conversion = toPoseFrame(raw)
        switch (conversion.kind) {
            case 'skipped':
                return 'skipped'
            case 'issue':
                this.reportIssue(issueFromStatus(conversion.status))
                return 'issue'
            case 'rejected':
                this.count({
                    rejected: this.counters.rejected + 1,
                    lastRejectReason: conversion.reason,
                })
                return 'rejected'
            case 'frame':
                break
        }
        const { frame } = conversion
        // The rep counter's filter and the 10 Hz gate need strictly increasing time.
        if (frame.timestampMs <= this.lastTimestampMs) {
            this.count({ outOfOrder: this.counters.outOfOrder + 1 })
            return 'outOfOrder'
        }
        this.lastTimestampMs = frame.timestampMs
        this.count({ delivered: this.counters.delivered + 1 })
        // A frame proves camera, model and inference work.
        if (this.snapshot.issue !== null) this.update({ issue: null })
        if (frame.inferenceMs !== undefined) {
            this.inferenceMs.push(frame.inferenceMs)
            if (this.inferenceMs.length > TIMED_FRAMES) this.inferenceMs.shift()
        }
        onFrame(frame)
        for (const watch of this.watchers) watch(frame)
        return 'delivered'
    }

    /** Sets (or clears, with `null`) the current issue. */
    reportIssue(issue: PoseIssue | null): void {
        if (this.snapshot.issue === issue) return
        this.update({ issue })
    }

    /** Clears `issue` only if it is the current one (other reporters keep theirs). */
    clearIssue(issue: PoseIssue): void {
        if (this.snapshot.issue === issue) this.update({ issue: null })
    }

    private count(change: Partial<PoseBusStats>): void {
        this.counters = { ...this.counters, ...change }
    }

    private update(change: Partial<PoseBusSnapshot>): void {
        this.snapshot = { ...this.snapshot, ...change }
        // Copied, so a listener may unsubscribe while being notified.
        for (const listener of Array.from(this.listeners)) listener()
    }
}
