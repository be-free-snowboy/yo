import type { MotionTrialResult } from '@yo/application'
import type { CameraView } from '@yo/domain'
import type { EnrollmentProposal, TemplateDraft } from '@yo/motion'
import { ko } from '../copy/ko'

/**
 * Where the 동작 등록 flow stands (spec: 영상 → 골격 → 정규화 → 확정, then 시험 5회).
 * Pure state transitions; the screen runs the use cases and the camera.
 */
export type EnrollmentStep =
    | { readonly kind: 'setup'; readonly view: CameraView }
    | { readonly kind: 'recordingReference'; readonly view: CameraView }
    | {
          readonly kind: 'readyForTrial'
          readonly draft?: TemplateDraft
          readonly proposal?: EnrollmentProposal
      }
    | {
          readonly kind: 'trialRunning'
          readonly draft?: TemplateDraft
          readonly proposal?: EnrollmentProposal
      }
    | { readonly kind: 'trialDone'; readonly result: MotionTrialResult }
    | { readonly kind: 'saved' }

export const EnrollmentFlow = {
    /** A starter template is calibrated by the trial alone; otherwise record first. */
    initial(needsTrial: boolean): EnrollmentStep {
        return needsTrial
            ? { kind: 'readyForTrial' }
            : { kind: 'setup', view: 'side' }
    },

    /** What the advisor's verdict means for the user, in one sentence. */
    adviceText(result: MotionTrialResult): string {
        const advice = result.advice
        switch (advice.kind) {
            case 'accept':
                return ko.enrollment.advice.accept
            case 'recalibrated':
                return ko.enrollment.advice.recalibrated
            case 'tryNextSignal':
                return ko.enrollment.advice.tryNextSignal
            case 'changeView':
                return ko.enrollment.advice.changeView(
                    advice.view === 'side'
                        ? ko.enrollment.viewSide
                        : ko.enrollment.viewFront
                )
            case 'reRecord':
                return ko.enrollment.advice.reRecord
        }
    },

    /** After a failed trial: the next step the advisor asks for. */
    afterFailure(result: MotionTrialResult): EnrollmentStep {
        const advice = result.advice
        if (advice.kind === 'changeView')
            return { kind: 'setup', view: advice.view }
        return { kind: 'setup', view: 'side' }
    },
}
