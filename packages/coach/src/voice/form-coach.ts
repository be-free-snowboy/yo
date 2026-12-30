import type { FormCue } from './coaching-lines'

/** One finished movement as the camera judged it. */
export interface ReviewedRep {
    readonly at: number
    /** It was a full repetition (it reached the counting mark). */
    readonly full: boolean
    readonly issues: readonly FormCue[]
    /** What could not be judged: neither a fault nor good form. */
    readonly unseen?: readonly FormCue[]
}

export type CoachReaction =
    | { readonly kind: 'correct'; readonly cue: FormCue }
    /** The last correction worked. */
    | { readonly kind: 'fixed'; readonly cue: FormCue }

export interface SetReview {
    /** Movements judged in the set. */
    readonly reps: number
    /** Of those, without anything to correct. */
    readonly clean: number
    /** The one thing to work on in the next set. */
    readonly focus?: FormCue
}

export interface FormCoachOptions {
    /**
     * Rehabilitation or a sore area: never push for more range than the user gives. Only
     * a movement too small to count is mentioned, once.
     */
    readonly gentle: boolean
    /** Least time and movements between two corrections. */
    readonly cooldownMs: number
    readonly cooldownReps: number
    /** The same correction is not repeated more often than this in a set. */
    readonly maxRepeats: number
}

const DEFAULTS: FormCoachOptions = {
    gentle: false,
    cooldownMs: 6000,
    cooldownReps: 2,
    maxRepeats: 3,
}

/** Most important first: what loads the back comes before how deep or fast it was. */
const PRIORITY: readonly FormCue[] = ['hips', 'trunk', 'depth', 'tempo']

/** How many recent movements decide whether a fault is a habit or a slip. */
const RECENT = 3

/**
 * Decides when a coach would speak. One thing at a time, only for a fault that comes back,
 * with quiet repetitions in between, and a word when it is fixed. A constant stream of
 * corrections is what people dislike most in camera coaches, and it does not teach better
 * (docs/product/camera-coaching.md).
 */
export class FormCoach {
    private readonly options: FormCoachOptions
    private readonly recent: ReviewedRep[] = []
    private readonly said = new Map<FormCue, number>()
    private readonly seen = new Map<FormCue, number>()
    private last:
        | { readonly cue: FormCue; readonly at: number; reps: number }
        | undefined
    private awaiting: FormCue | undefined
    private reps = 0
    private clean = 0

    constructor(options: Partial<FormCoachOptions> = {}) {
        this.options = { ...DEFAULTS, ...options }
    }

    review(rep: ReviewedRep): CoachReaction | null {
        const issues = this.relevant(rep)
        this.reps += 1
        const unseen = rep.unseen ?? []
        if (issues.length === 0 && unseen.length === 0) this.clean += 1
        for (const cue of issues)
            this.seen.set(cue, (this.seen.get(cue) ?? 0) + 1)
        this.recent.push({ ...rep, issues })
        if (this.recent.length > RECENT) this.recent.shift()
        if (this.last) this.last.reps += 1

        const awaited = this.awaiting
        if (
            awaited &&
            !issues.includes(awaited) &&
            !unseen.includes(awaited) &&
            rep.full
        ) {
            this.awaiting = undefined
            if (issues.length === 0) return { kind: 'fixed', cue: awaited }
        }
        const cue = PRIORITY.find((c) => issues.includes(c) && this.due(c, rep))
        if (!cue) return null
        this.said.set(cue, (this.said.get(cue) ?? 0) + 1)
        this.last = { cue, at: rep.at, reps: 0 }
        this.awaiting = cue
        return { kind: 'correct', cue }
    }

    /** What to show in the rest after the set. */
    summary(): SetReview {
        let focus: FormCue | undefined
        for (const cue of PRIORITY)
            if (
                (this.seen.get(cue) ?? 0) >= 2 &&
                (focus === undefined ||
                    (this.seen.get(cue) ?? 0) > (this.seen.get(focus) ?? 0))
            )
                focus = cue
        return {
            reps: this.reps,
            clean: this.clean,
            ...(focus ? { focus } : {}),
        }
    }

    private relevant(rep: ReviewedRep): readonly FormCue[] {
        return this.options.gentle && rep.full
            ? rep.issues.filter((c) => c !== 'depth')
            : rep.issues
    }

    private due(cue: FormCue, rep: ReviewedRep): boolean {
        const { cooldownMs, cooldownReps, maxRepeats, gentle } = this.options
        const limit = gentle && cue === 'depth' ? 1 : maxRepeats
        if ((this.said.get(cue) ?? 0) >= limit) return false
        if (
            this.last &&
            (rep.at - this.last.at < cooldownMs ||
                this.last.reps < cooldownReps)
        )
            return false
        // A movement that did not count needs an answer now; other faults must come back.
        if (cue === 'depth' && !rep.full) return true
        return this.recent.filter((r) => r.issues.includes(cue)).length >= 2
    }
}
