import {
    Result,
    WeekPlan,
    emptyWeekDays,
    WEEKDAYS,
    type ExerciseId,
    type IdGenerator,
    type SetPiece,
    type SetPieceId,
    type WeekPlan as Plan,
} from '@yo/domain'
import type { Repositories, UnitOfWork } from '../ports/repositories'
import { ApplicationError } from '../shared/errors'
import { PendingExercises } from '../shared/pending-exercises'
import { SettingKeys } from '../shared/setting-keys'
import { transact } from '../shared/transaction'
import type { Outcome, UseCase } from '../shared/use-case'
import type { ReviewProposal } from './prepare-weekly-review'

export interface ReviewDecision {
    /** Next week's plan, now active. */
    readonly plan: Plan
    readonly storedGoals: number
    /**
     * Spec "주간 리뷰를 수락할 때마다 JSON 백업 파일을 만들어 … 권합니다": the UI offers
     * `ExportBackup` now; `lastExportedAt` tells how stale the last backup is.
     */
    readonly offerBackup: { readonly lastExportedAt?: number }
}

const KEEP_REASON = '이번 주 목표를 그대로 유지해요.'

/** Checks that the proposal still applies, then writes the decision atomically. */
async function decide(
    repos: Repositories,
    proposal: ReviewProposal,
    write: () => Promise<
        Result<{ plan: Plan; goals: readonly SetPiece[] }, ApplicationError>
    >
): Promise<Result<ReviewDecision, ApplicationError>> {
    const reviewed = await repos.plans.get(proposal.reviewedPlanId)
    if (!reviewed || reviewed.status !== 'active')
        return Result.err(
            new ApplicationError(
                'review.stale',
                'This review was already decided or its week changed'
            )
        )
    if (await repos.plans.activeOn(proposal.weekStart))
        return Result.err(
            new ApplicationError(
                'review.already_decided',
                'Next week already has an active plan'
            )
        )
    const written = await write()
    if (!written.ok) return Result.err(written.error)
    const activated = written.value.plan.activate()
    if (!activated.ok)
        return Result.err(
            new ApplicationError('review.plan', activated.error.message)
        )
    await repos.plans.save(reviewed.archive())
    await repos.plans.save(activated.value)
    // Registered exercises the review placed are no longer waiting.
    await PendingExercises.remove(
        repos.settings,
        proposal.review.diffs
            .filter((d) => d.decision.action === 'add')
            .map((d) => d.exerciseId)
    )
    if (proposal.startsScheduleOn)
        await repos.settings.set(
            SettingKeys.scheduleStartedOn,
            proposal.startsScheduleOn.toString()
        )
    const last = await repos.settings.get(SettingKeys.lastBackupAt)
    const lastExportedAt = last === undefined ? undefined : Number(last)
    return Result.ok({
        plan: activated.value,
        storedGoals: written.value.goals.length,
        offerBackup:
            lastExportedAt !== undefined && Number.isFinite(lastExportedAt)
                ? { lastExportedAt }
                : {},
    })
}

/**
 * Trial #4, E2: the proposal's goal versions were numbered against the histories as
 * they were when it was prepared. If anything wrote a version since (an `EditGoal` for
 * next week during the review, a removed motion template), storing them would give one
 * exercise two versions with the same revision — every later read of that history
 * fails and the app cannot show today or start a workout. Such a proposal is stale: the
 * review must be prepared again (which also keeps the user's own edit).
 */
async function goalsChangedSince(
    repos: Pick<Repositories, 'setPieces'>,
    goals: readonly SetPiece[]
): Promise<ApplicationError | undefined> {
    const first = new Map<ExerciseId, number>()
    for (const goal of goals)
        first.set(
            goal.exerciseId,
            Math.min(first.get(goal.exerciseId) ?? goal.revision, goal.revision)
        )
    for (const [exerciseId, revision] of first) {
        const history = await repos.setPieces.historyFor(exerciseId)
        if (history.nextRevision() !== revision)
            return new ApplicationError(
                'review.stale',
                'Goals changed since this review was prepared; prepare it again'
            )
    }
    return undefined
}

/**
 * Accepts the proposal: new goal versions, any restart-week exercises and templates,
 * next week's plan activated and the reviewed week archived — one transaction, so a
 * crash can never leave half a week (invariants 4 and 5).
 */
export class AcceptWeeklyReview implements UseCase<
    ReviewProposal,
    ReviewDecision
> {
    constructor(private readonly deps: { readonly uow: UnitOfWork }) {}

    execute(proposal: ReviewProposal): Outcome<ReviewDecision> {
        return transact<ReviewDecision>(this.deps.uow, (repos) =>
            decide(repos, proposal, async () => {
                const stale = await goalsChangedSince(repos, proposal.newGoals)
                if (stale) return Result.err(stale)
                for (const exercise of proposal.newExercises)
                    await repos.exercises.save(exercise)
                for (const template of proposal.newTemplates)
                    await repos.templates.save(template)
                for (const goal of proposal.newGoals)
                    await repos.setPieces.save(goal)
                return Result.ok({
                    plan: proposal.plan,
                    goals: proposal.newGoals,
                })
            })
        )
    }
}

const SAFETY_SWITCHES: ReadonlySet<string> = new Set([
    'pain-red',
    'sore-area',
    'equipment',
])

/**
 * Declines the proposed changes ("거절"): next week repeats this week's layout with the
 * goals in effect — except that an exercise the pain light removed stays out (P3), and
 * a reps goal whose template was removed becomes a timed one (invariant 3).
 */
export class KeepCurrentGoals implements UseCase<
    ReviewProposal,
    ReviewDecision
> {
    constructor(
        private readonly deps: {
            readonly uow: UnitOfWork
            readonly ids: IdGenerator
        }
    ) {}

    execute(proposal: ReviewProposal): Outcome<ReviewDecision> {
        const { uow, ids } = this.deps
        // Pain and the 설정 conditions are not progression: an exercise they removed
        // or switched to an easier variant stays out when the user keeps the goals
        // (P3; trial #5, P6). The easier variant itself is a rule's proposal, so it
        // does not come in.
        const removed = new Set<ExerciseId>(
            proposal.review.diffs
                .filter(
                    (d) =>
                        d.decision.action === 'remove' ||
                        (d.decision.action === 'switchEasier' &&
                            SAFETY_SWITCHES.has(d.decision.ruleId))
                )
                .map((d) => d.exerciseId)
        )
        const from = proposal.weekStart
        return transact<ReviewDecision>(uow, (repos) =>
            decide(repos, proposal, async () => {
                const reviewed = await repos.plans.get(proposal.reviewedPlanId)
                const active = new Set(
                    (await repos.exercises.list()).map((e) => e.id)
                )
                const goalFor = new Map<SetPieceId, SetPieceId | null>()
                const goals: SetPiece[] = []
                for (const id of reviewed?.allSetPieceIds() ?? []) {
                    const piece = await repos.setPieces.get(id)
                    const exercise =
                        piece && active.has(piece.exerciseId)
                            ? await repos.exercises.get(piece.exerciseId)
                            : undefined
                    if (!piece || !exercise || removed.has(exercise.id)) {
                        goalFor.set(id, null)
                        continue
                    }
                    const history = await repos.setPieces.historyFor(
                        exercise.id
                    )
                    let goal = history.currentAt(from) ?? piece
                    if (!goal.isCompatibleWith(exercise)) {
                        const converted = history.convertToTimed(
                            goal,
                            ids.next<'SetPiece'>('sp'),
                            {
                                validFrom: from,
                                source: 'rule',
                                reason: KEEP_REASON,
                            },
                            exercise
                        )
                        if (!converted.ok)
                            return Result.err(
                                new ApplicationError(
                                    'review.keep',
                                    converted.error.message
                                )
                            )
                        await repos.setPieces.save(converted.value)
                        goals.push(converted.value)
                        goal = converted.value
                    }
                    goalFor.set(id, goal.id)
                }
                const days = emptyWeekDays()
                const mapIds = (pieceIds: readonly SetPieceId[]) => [
                    ...new Set(
                        pieceIds.flatMap((id) => {
                            const to = goalFor.get(id)
                            return to ? [to] : []
                        })
                    ),
                ]
                if (proposal.layoutDays && proposal.layoutDays.length > 0) {
                    // A partial first week is not the schedule (trial #3, N4).
                    const all = mapIds(reviewed?.allSetPieceIds() ?? [])
                    for (const day of proposal.layoutDays) days[day] = [...all]
                } else {
                    for (const day of WEEKDAYS)
                        days[day] = mapIds(reviewed?.setPiecesOn(day) ?? [])
                }
                // Keeping the goals still brings in newly registered exercises: they are
                // the user's own choice, not a change the rules proposed.
                const added: SetPieceId[] = []
                for (const diff of proposal.review.diffs) {
                    if (diff.decision.action !== 'add') continue
                    const goal = (
                        await repos.setPieces.historyFor(diff.exerciseId)
                    ).currentAt(from)
                    if (goal && active.has(diff.exerciseId)) added.push(goal.id)
                }
                const training = WEEKDAYS.filter((d) => days[d].length > 0)
                for (const day of training.length > 0
                    ? training
                    : (reviewed?.plannedDays() ?? []))
                    days[day] = [
                        ...days[day],
                        ...added.filter((id) => !days[day].includes(id)),
                    ]
                const plan = WeekPlan.create({
                    id: ids.next<'WeekPlan'>('plan'),
                    weekStart: from,
                    days,
                    status: 'proposed',
                    rationale: KEEP_REASON,
                })
                if (!plan.ok)
                    return Result.err(
                        new ApplicationError('review.keep', plan.error.message)
                    )
                return Result.ok({ plan: plan.value, goals })
            })
        )
    }
}
