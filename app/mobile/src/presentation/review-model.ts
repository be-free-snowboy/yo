import type { ReviewProposal } from '@yo/application'
import type { ExerciseId, Target } from '@yo/domain'
import type { RingValues } from '@yo/ui'
import { ko } from '../copy/ko'
import { formatDose, formatShortDate, formatWeekdays } from './format'

export interface DiffRow {
    readonly exerciseId: ExerciseId
    readonly name: string
    readonly before?: string
    readonly after: string
    /** The one-line reason (AI-worded when connected, else the rule's own). */
    readonly reason: string
    readonly changed: boolean
    readonly removed: boolean
    /** Progression stopped for pain (P3). */
    readonly stopped: boolean
    /** Next week's goal, for "고치기". */
    readonly goal?: { readonly sets: number; readonly target: Target }
}

export interface ReviewModel {
    readonly weekLabel: string
    readonly rings: RingValues
    readonly adherence: string
    readonly source: string
    readonly feedback: readonly string[]
    readonly perExercise: readonly string[]
    readonly recountHints: readonly string[]
    readonly rows: readonly DiffRow[]
    readonly days: string
    readonly schedule?: { readonly reason: string; readonly days: string }
    readonly restart?: string
    readonly startsNow: boolean
}

/** "무엇이 왜 바뀌었는지": the proposal as the review screen shows it. */
export function toReviewModel(proposal: ReviewProposal): ReviewModel {
    const { review } = proposal
    const rows = review.diffs.map((diff): DiffRow => {
        const after = diff.after
        return {
            exerciseId: diff.exerciseId,
            name: after?.name ?? diff.name,
            ...(diff.before
                ? { before: formatDose(diff.before.sets, diff.before.target) }
                : {}),
            after: after
                ? formatDose(after.sets, after.target)
                : ko.review.removed,
            reason:
                proposal.aiReasons.get(diff.exerciseId) ?? diff.decision.reason,
            changed: diff.changed,
            removed: after === undefined,
            stopped: diff.decision.stopped === true,
            ...(after
                ? { goal: { sets: after.sets, target: after.target } }
                : {}),
        }
    })
    const suggestion = review.scheduleSuggestion
    return {
        weekLabel: `${formatShortDate(proposal.weekStart)}부터`,
        rings: {
            volume: proposal.rings.volume,
            achievement: proposal.rings.achievement,
            consistency: proposal.rings.consistency,
        },
        adherence: ko.review.adherence(
            review.adherence.trainedDays,
            review.adherence.plannedDays
        ),
        source:
            proposal.source === 'ai'
                ? ko.review.aiSource
                : proposal.aiFallback
                  ? ko.review.aiFallback
                  : ko.review.rulesSource,
        feedback: proposal.feedback.sentences,
        perExercise: proposal.feedback.perExercise,
        recountHints: proposal.feedback.recountHints,
        rows,
        days: formatWeekdays(proposal.plan.plannedDays()),
        ...(suggestion
            ? {
                  schedule: {
                      reason: suggestion.reason,
                      days: formatWeekdays(suggestion.days),
                  },
              }
            : {}),
        ...(proposal.restart ? { restart: proposal.restart.reason } : {}),
        startsNow: proposal.startsScheduleOn !== undefined,
    }
}
