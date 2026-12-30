import type { PoseFrame } from '../pose/pose-frame'
import {
    FramingAssessor,
    type BodyBox,
    type FramingIssue,
    type FramingOptions,
    type Posture,
} from './framing-assessor'

export interface FramingState {
    /** The instruction to give now, `null` once the body is well in the picture. */
    readonly issue: FramingIssue | null
    /** When the body became well framed without interruption, if it is. */
    readonly goodSince: number | undefined
    readonly box: BodyBox | null
}

export interface FramingMonitorOptions extends FramingOptions {
    /** A new problem must last this long before it replaces what is on screen. */
    readonly issueMs: number
    /** Good framing must last this long before it counts (one lucky frame is not it). */
    readonly goodMs: number
}

/**
 * `FramingAssessor` over time: the instruction only changes when a reading persists, so
 * a flickering joint never makes the coach contradict itself.
 */
export class FramingMonitor {
    private readonly assessor: FramingAssessor
    private readonly issueMs: number
    private readonly goodMs: number
    private state: FramingState = {
        issue: 'noPerson',
        goodSince: undefined,
        box: null,
    }
    /** Readings that disagree with the current state, since the first of them. */
    private since: number | undefined
    private readonly votes = new Map<FramingIssue | null, number>()

    constructor(
        posture: Posture = 'standing',
        options: Partial<FramingMonitorOptions> = {}
    ) {
        const { issueMs = 600, goodMs = 400, ...rest } = options
        this.assessor = new FramingAssessor(posture, rest)
        this.issueMs = issueMs
        this.goodMs = goodMs
    }

    get current(): FramingState {
        return this.state
    }

    update(frame: PoseFrame): FramingState {
        const { issue, box } = this.assessor.assess(frame)
        const at = frame.timestampMs
        if (issue === this.state.issue) {
            this.clearVotes()
        } else {
            // Good and bad readings are different claims; two bad readings are not. A cut
            // foot may read as "feetOut" and "unclear" in turn: the more common one wins.
            if ((issue === null) !== this.votes.has(null)) this.clearVotes()
            this.since ??= at
            this.votes.set(issue, (this.votes.get(issue) ?? 0) + 1)
            const needed = issue === null ? this.goodMs : this.issueMs
            if (at - this.since >= needed) {
                this.state = {
                    issue: this.winner(),
                    goodSince: issue === null ? this.since : undefined,
                    box,
                }
                this.clearVotes()
                return this.state
            }
        }
        this.state = { ...this.state, box }
        return this.state
    }

    private clearVotes(): void {
        this.since = undefined
        this.votes.clear()
    }

    private winner(): FramingIssue | null {
        let best: FramingIssue | null = null
        let most = 0
        for (const [issue, votes] of this.votes)
            if (votes > most) {
                best = issue
                most = votes
            }
        return best
    }
}
