import type { ReviewProposal, TodayOverview } from '@yo/application'
import {
    LocalDate,
    asId,
    type Result,
    type DomainError,
    type ExerciseId,
    type SessionId,
    type SetPiece,
    type WeekPlan,
} from '@yo/domain'
import type { Phone } from './phone'

/** Unwraps a use case's outcome, naming the error code when it failed. */
export function ok<T>(result: Result<T, DomainError>, what = 'use case'): T {
    if (!result.ok)
        throw new Error(
            `${what}: ${result.error.code} — ${result.error.message}`
        )
    return result.value
}

/** The 오늘 screen (the camera is there: this is a phone). */
export async function today(phone: Phone): Promise<TodayOverview> {
    return ok(await phone.app.today.execute({ cameraAvailable: true }), 'today')
}

/** Exercise ids on the 오늘 screen, in order. */
export const itemIds = (overview: TodayOverview): string[] =>
    overview.items.map((i) => i.exerciseId)

/** The morning after: answers every due next-morning pain question with `pain`. */
export async function answerMorningPain(
    phone: Phone,
    pain: number
): Promise<readonly SessionId[]> {
    const due = (await today(phone)).morningPainDue
    for (const sessionId of due)
        ok(
            await phone.app.morningPain.execute({ sessionId, pain }),
            'morning pain'
        )
    return due
}

/** The goal versions a proposal plans (new versions first, stored ones otherwise). */
export async function goalsOf(
    phone: Phone,
    plan: WeekPlan,
    proposal?: ReviewProposal
): Promise<Map<ExerciseId, SetPiece>> {
    const out = new Map<ExerciseId, SetPiece>()
    for (const id of plan.allSetPieceIds()) {
        const piece =
            proposal?.newGoals.find((g) => g.id === id) ??
            (await phone.stored.setPieces.get(id))
        if (piece) out.set(piece.exerciseId, piece)
    }
    return out
}

/** Exercise ids a plan holds, sorted. */
export async function exercisesOf(
    phone: Phone,
    plan: WeekPlan,
    proposal?: ReviewProposal
): Promise<string[]> {
    return [...(await goalsOf(phone, plan, proposal)).keys()].toSorted()
}

/** The plan active on a local date, as stored. */
export async function activePlanOn(
    phone: Phone,
    date: string
): Promise<WeekPlan | undefined> {
    return phone.stored.plans.activeOn(LocalDate.of(date))
}

export const ex = (key: string) => asId<'Exercise'>(`ex.${key}`)
