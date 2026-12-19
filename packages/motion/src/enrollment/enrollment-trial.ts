import { SignalSpecs, type CameraView } from '@yo/domain'
import type { PoseFrame } from '../pose/pose-frame'
import {
    RepCountingSession,
    type CountingSpec,
} from '../counting/rep-counting-session'
import type { EnrollmentProposal, TemplateDraft } from './motion-enrollment'
import { StarterCalibrator, type StarterSpec } from './starter-calibrator'

export interface TrialResult {
    readonly expected: number
    readonly counted: number
    readonly matches: boolean
    readonly rejected: number
}

export type TrialAdvice =
    | { readonly kind: 'accept' }
    | { readonly kind: 'tryNextSignal'; readonly draft: TemplateDraft }
    | { readonly kind: 'recalibrated'; readonly draft: TemplateDraft }
    | { readonly kind: 'changeView'; readonly view: CameraView }
    | { readonly kind: 'reRecord' }

/**
 * The 5-rep confirmation (spec "시험 5회로 확인"): replays live frames through the
 * counter with the proposed template; the user confirms the count matches.
 */
export class EnrollmentTrial {
    constructor(readonly expected = 5) {}

    evaluate(draft: CountingSpec, frames: readonly PoseFrame[]): TrialResult {
        const session = new RepCountingSession(draft)
        for (const frame of frames) session.ingest(frame)
        const snap = session.snapshot()
        const rejected =
            snap.rejected.tooFast +
            snap.rejected.tooSlow +
            snap.rejected.outOfFrame
        return {
            expected: this.expected,
            counted: snap.count,
            matches: snap.count === this.expected,
            rejected,
        }
    }
}

/**
 * What to do after a trial (spec "틀리면 다른 신호나 촬영 각도를 제안"): try the next
 * ranked signal that counts the trial correctly; otherwise suggest the other camera view
 * (side view is best for up-down motions); otherwise record again.
 */
export class TrialAdvisor {
    constructor(private readonly calibrator = new StarterCalibrator()) {}

    /**
     * @param proposal the enrollment proposal, or `undefined` when `current` is a
     *   library starter template (no reference clip was recorded).
     */
    advise(
        proposal: EnrollmentProposal | undefined,
        current: StarterSpec,
        trial: TrialResult,
        trialFrames: readonly PoseFrame[],
        triedViews: readonly CameraView[] = [current.view]
    ): TrialAdvice {
        if (trial.matches) return { kind: 'accept' }
        const evaluator = new EnrollmentTrial(trial.expected)
        // 1. Same signal, calibrated to this user's own range of motion (B2).
        const recalibrated = this.calibrator.fromTrial(current, trialFrames)
        if (
            recalibrated.ok &&
            evaluator.evaluate(recalibrated.value, trialFrames).matches
        ) {
            return { kind: 'recalibrated', draft: recalibrated.value }
        }
        // 2. Another signal from the reference clip that counts the trial correctly.
        for (const candidate of proposal?.ranked ?? []) {
            if (
                !candidate.draft ||
                SignalSpecs.equals(candidate.signal, current.signal)
            )
                continue
            if (evaluator.evaluate(candidate.draft, trialFrames).matches) {
                return { kind: 'tryNextSignal', draft: candidate.draft }
            }
        }
        // 3. Another camera view, then a new reference recording.
        const other: CameraView = current.view === 'side' ? 'front' : 'side'
        if (!triedViews.includes(other))
            return { kind: 'changeView', view: other }
        return { kind: 'reRecord' }
    }
}
