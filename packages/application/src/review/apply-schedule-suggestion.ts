import {
    Result,
    WeekPlan,
    emptyWeekDays,
    type IdGenerator,
    type SetPieceId,
} from '@yo/domain'
import { ApplicationError } from '../shared/errors'
import type { Outcome, UseCase } from '../shared/use-case'
import type { ReviewProposal } from './prepare-weekly-review'

/**
 * "주 N일 대신 M일로 줄일까요?" — the user takes the review's schedule suggestion. Pure:
 * it returns the same proposal laid out on the suggested days (every exercise on each
 * day, in their order), still unsaved; accepting it is `AcceptWeeklyReview` as usual.
 */
export class ApplyScheduleSuggestion implements UseCase<
    ReviewProposal,
    ReviewProposal
> {
    constructor(private readonly deps: { readonly ids: IdGenerator }) {}

    execute(proposal: ReviewProposal): Outcome<ReviewProposal> {
        const suggestion = proposal.review.scheduleSuggestion
        if (!suggestion)
            return Promise.resolve(
                Result.err(
                    new ApplicationError(
                        'review.no_suggestion',
                        'This review suggests no schedule change'
                    )
                )
            )
        const all: SetPieceId[] = []
        for (const day of proposal.plan.plannedDays())
            for (const id of proposal.plan.setPiecesOn(day))
                if (!all.includes(id)) all.push(id)
        const days = emptyWeekDays()
        for (const day of suggestion.days) days[day] = [...all]
        const plan = WeekPlan.create({
            id: this.deps.ids.next<'WeekPlan'>('plan'),
            weekStart: proposal.plan.weekStart,
            days,
            status: 'proposed',
            rationale: suggestion.reason,
        })
        if (!plan.ok)
            return Promise.resolve(
                Result.err(
                    new ApplicationError('review.schedule', plan.error.message)
                )
            )
        const { scheduleSuggestion: _taken, ...review } = proposal.review
        return Promise.resolve(
            Result.ok({
                ...proposal,
                plan: plan.value,
                layoutDays: suggestion.days,
                review,
            })
        )
    }
}
