import { Targets } from '@yo/domain'
import {
    ESTIMATED_SECONDS_PER_REP,
    WorkoutProgram,
    type ProgramItem,
} from '../session/workout-program'

export interface MinimumSessionOptions {
    /** Spec: "5분 분량". */
    readonly budgetSeconds: number
    readonly restSec: number
    /** Never shrink a target below this share of the goal. */
    readonly minShare: number
}

export const MINIMUM_SESSION_DEFAULTS: MinimumSessionOptions = {
    budgetSeconds: 300,
    restSec: 15,
    minShare: 0.3,
}

/**
 * The 5-minute version of today's workout (spec "최소 버전 세션", P1): one set of each
 * exercise in plan order, short rests, targets scaled down until the whole session fits
 * the budget; exercises that cannot fit are dropped from the end. The session is
 * flagged `minimal` and still counts for the consistency ring.
 */
export class MinimumSessionBuilder {
    private readonly options: MinimumSessionOptions

    constructor(options: Partial<MinimumSessionOptions> = {}) {
        this.options = { ...MINIMUM_SESSION_DEFAULTS, ...options }
    }

    build(items: readonly ProgramItem[]): ProgramItem[] {
        const { budgetSeconds, restSec, minShare } = this.options
        const reason = '바쁜 날 5분 버전이에요.'
        const shrink = (item: ProgramItem, share: number): ProgramItem => {
            const amount = Targets.amount(item.dose.target)
            const scaled = Math.max(1, Math.round(amount * share))
            return {
                ...item,
                dose: {
                    sets: 1,
                    restSec,
                    target: Targets.withAmount(item.dose.target, scaled),
                },
                adjustment: reason,
            }
        }
        for (let count = items.length; count > 0; count--) {
            const chosen = items.slice(0, count)
            for (let share = 1; share >= minShare - 1e-9; share -= 0.1) {
                const candidate = chosen.map((item) => shrink(item, share))
                if (
                    WorkoutProgram.estimateTotalSeconds(candidate) <=
                    budgetSeconds
                )
                    return candidate
            }
        }
        // Nothing fits even at the smallest share: one set of the first exercise, its
        // amount cut to whatever fits the budget, so the promise "5분" holds (m7).
        const first = items[0]
        if (!first) return []
        const perUnit =
            first.dose.target.type === 'reps' ? ESTIMATED_SECONDS_PER_REP : 1
        const fit = Math.max(1, Math.floor(budgetSeconds / perUnit))
        const amount = Math.min(
            Targets.amount(shrink(first, minShare).dose.target),
            fit
        )
        return [
            {
                ...shrink(first, 1),
                dose: {
                    sets: 1,
                    restSec,
                    target: Targets.withAmount(first.dose.target, amount),
                },
            },
        ]
    }
}
