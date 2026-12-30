import { BodyNormalizer } from '../pose/body-normalizer'
import type { PoseFrame } from '../pose/pose-frame'
import type { FormIssue, FormProfile, FormRule } from './form-profile'
import { SelfReference, median } from './self-reference'

/** Where the movement is between rest (0) and the user's own full range (1). */
export interface MovementLevel {
    readonly progress: number
    /** The progress at which a repetition counts. */
    readonly mark: number
}

/** One finished excursion from rest and back, judged. */
export interface RepReview {
    readonly at: number
    readonly durationMs: number
    /** Furthest progress reached. */
    readonly peak: number
    /** It reached the mark, so it is a full repetition. */
    readonly full: boolean
    readonly issues: readonly FormIssue[]
    /**
     * Rules whose joints were not clear long enough to judge. Not a fault, and not good
     * form either: nothing may be concluded from them.
     */
    readonly unseen: readonly FormIssue[]
}

/** What the skeleton should highlight right now. */
export interface LiveFault {
    readonly issue: FormIssue
    readonly joints: readonly number[]
}

export interface FormMonitorOptions {
    /** Progress above which the user has clearly left rest. */
    readonly leave: number
    /** Progress below which the excursion is over. */
    readonly settle: number
    /** Peaks below this are fidgeting, not an attempt. */
    readonly attempt: number
    /** Posture is judged in the deeper part of the movement only. */
    readonly judgeFrom: number
    /** Peaks below this share of the user's own range are short, even when they count. */
    readonly shortRange: number
    /** A rule must stay broken this long to be a fault: flickering joints are not one. */
    readonly faultMs: number
    /** Without a usable frame for this long, what was seen before is forgotten. */
    readonly gapMs: number
    /** The angle of a repetition is what was seen this close to its furthest point. */
    readonly farEndMs: number
}

const DEFAULTS: FormMonitorOptions = {
    leave: 0.3,
    settle: 0.22,
    attempt: 0.4,
    judgeFrom: 0.5,
    shortRange: 0.8,
    faultMs: 300,
    gapMs: 500,
    farEndMs: 200,
}

interface Tally {
    readonly rule: FormRule
    broken: boolean
    brokenSince: number | undefined
    /** Frames of the deeper part in which the rule could and could not be measured. */
    measured: number
    missed: number
    /** What was measured in this excursion. */
    readonly values: { readonly at: number; readonly value: number }[]
    /** The user's own first repetitions of this set. */
    readonly own: SelfReference
}

/**
 * Judges form during a set. It never counts: it watches the same movement the counter
 * watches, and reviews each excursion once it is over. A rule whose joints are not clear
 * is skipped, never guessed, so poor light makes the coach quiet instead of wrong.
 */
export class FormMonitor {
    private readonly normalizer = new BodyNormalizer()
    private readonly options: FormMonitorOptions
    private readonly tallies: Tally[]
    private startedAt: number | undefined
    private lastAt: number | undefined
    /** Rest was seen, so the next excursion is seen from its beginning. */
    private rested = false
    private peak = 0
    private peakAt = 0
    private fault: LiveFault | undefined

    constructor(
        private readonly profile: FormProfile,
        options: Partial<FormMonitorOptions> = {}
    ) {
        this.options = { ...DEFAULTS, ...options }
        this.tallies = profile.rules.map((rule) => ({
            rule,
            broken: false,
            brokenSince: undefined,
            measured: 0,
            missed: 0,
            values: [],
            own: new SelfReference(),
        }))
    }

    /** The fault visible now, for the skeleton. */
    get live(): LiveFault | undefined {
        return this.fault
    }

    /**
     * Forgets the set so far (it starts, or the user left the picture). Whoever comes back
     * may stand somewhere else, so the first repetitions no longer compare.
     */
    reset(): void {
        this.restart()
        for (const t of this.tallies) t.own.forget()
    }

    /** Forgets a half-seen excursion. */
    private restart(): void {
        this.rested = false
        this.finish()
    }

    private finish(): void {
        this.startedAt = undefined
        this.peak = 0
        this.fault = undefined
        for (const t of this.tallies) {
            t.broken = false
            t.brokenSince = undefined
            t.measured = 0
            t.missed = 0
            t.values.length = 0
        }
    }

    /** Feeds one frame; returns the review of the excursion it completes, if any. */
    observe(frame: PoseFrame, level: MovementLevel | null): RepReview | null {
        const pose = this.normalizer.normalize(frame)
        if (!level || !pose) return null
        const at = frame.timestampMs
        const { leave, settle, attempt, judgeFrom, faultMs, gapMs } =
            this.options
        if (this.lastAt !== undefined && at - this.lastAt > gapMs)
            this.restart()
        this.lastAt = at
        if (this.startedAt === undefined) {
            if (level.progress <= settle) this.rested = true
            if (!this.rested || level.progress < leave) return null
            this.startedAt = at
        }
        if (level.progress > this.peak) {
            this.peak = level.progress
            this.peakAt = at
        }

        if (level.progress >= judgeFrom)
            for (const t of this.tallies) {
                const value = t.rule.measure(pose)
                if (value === null) {
                    t.missed += 1
                    continue
                }
                t.measured += 1
                t.values.push({ at, value })
                if (value <= t.rule.limit) {
                    t.brokenSince = undefined
                    continue
                }
                t.brokenSince ??= at
                if (at - t.brokenSince >= faultMs) t.broken = true
            }
        const lasting = this.tallies.find(
            (t) => t.brokenSince !== undefined && at - t.brokenSince >= faultMs
        )
        this.fault = lasting
            ? { issue: lasting.rule.issue, joints: lasting.rule.joints }
            : undefined

        if (level.progress > settle) return null
        const review =
            this.peak >= attempt
                ? this.review(at, at - this.startedAt, level.mark)
                : null
        this.finish()
        return review
    }

    private review(at: number, durationMs: number, mark: number): RepReview {
        const full = this.peak >= mark
        // Only full repetitions teach or are compared: a half one ends at another angle.
        const own = new Map(
            full
                ? this.tallies.map((t) => [t, t.own.judge(this.farEnd(t))])
                : []
        )
        const issues: FormIssue[] = this.tallies
            .filter((t) => t.broken || own.get(t) === 'off')
            .map((t) => t.rule.issue)
        if (this.peak < Math.max(mark, this.options.shortRange))
            issues.push('depth')
        // A half movement is quick by nature: rushing is only judged on full ones.
        if (full && durationMs < this.profile.minTempoMs) issues.push('tempo')
        // A fault that was seen stands; otherwise most of the movement must have been clear.
        const unseen = this.tallies
            .filter(
                (t) => !issues.includes(t.rule.issue) && t.measured <= t.missed
            )
            .map((t) => t.rule.issue)
        return { at, durationMs, peak: this.peak, full, issues, unseen }
    }

    private farEnd(t: Tally): number | null {
        const near = t.values.filter(
            (v) => Math.abs(v.at - this.peakAt) <= this.options.farEndMs
        )
        return near.length > 0 ? median(near.map((v) => v.value)) : null
    }
}
