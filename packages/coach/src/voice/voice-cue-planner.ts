import type { CoachMoment, FormCue, SetupCue } from './coaching-lines'
import type { ClipSpec, CueCatalog, CueSubject, VoiceCue } from './cue-catalog'
import type { RunnerEvent, RunnerPhase } from '../session/workout-runner'
import type { WorkoutProgram } from '../session/workout-program'

export interface ScheduledCue {
    readonly at: number
    readonly cue: VoiceCue
}

export interface VoicePlanOptions {
    /** Timed phases at least this long get "절반" and "10초 남았어요". */
    readonly halfMinSeconds: number
    readonly secondsLeft: number
    /** Announce "마지막 N회" when this many reps remain. */
    readonly lastReps: number
    /** Count every rep aloud. */
    readonly countReps: boolean
}

export const VOICE_PLAN_DEFAULTS: VoicePlanOptions = {
    halfMinSeconds: 20,
    secondsLeft: 10,
    lastReps: 3,
    countReps: true,
}

/**
 * Turns workout events into a timeline of voice cues (P1: no need to look at the
 * screen). Phase cues are planned with absolute times when the phase starts, so the
 * player can pre-schedule them; after a pause, `resumed` re-plans only the cues still
 * ahead.
 */
export class VoiceCuePlanner {
    private readonly options: VoicePlanOptions

    constructor(
        private readonly catalog: CueCatalog,
        private readonly program: WorkoutProgram,
        options: Partial<VoicePlanOptions> = {}
    ) {
        this.options = { ...VOICE_PLAN_DEFAULTS, ...options }
    }

    /** Cues caused by runner events (`now` filters cues already in the past). */
    plan(events: readonly RunnerEvent[], now: number): ScheduledCue[] {
        const out: ScheduledCue[] = []
        let resumed = false
        for (const event of events) {
            if (event.type === 'paused')
                out.push({ at: event.at, cue: this.catalog.paused() })
            if (event.type === 'resumed') {
                resumed = true
                out.push({ at: event.at, cue: this.catalog.resumed() })
            }
            if (event.type === 'phase')
                out.push(
                    ...withoutOverlaps(this.forPhase(event.phase, !resumed))
                )
            if (event.type === 'finished' && event.reason === 'completed') {
                out.push({
                    at: event.at,
                    cue: this.catalog.finish(event.metSets, event.plannedSets),
                })
            }
        }
        return out
            .filter((c) => c.at >= now - 250)
            .toSorted((a, b) => a.at - b.at)
    }

    /** Cues for a camera/manual rep count change. */
    forRep(count: number, target: number | undefined): VoiceCue[] {
        const cues: VoiceCue[] = []
        if (this.options.countReps && count > 0) {
            const rep = this.catalog.rep(count)
            // Beyond the pre-rendered range the count is spoken live (screen on) only.
            cues.push(
                count > this.maxRepClip()
                    ? { ...rep, clips: Object.freeze([]) }
                    : rep
            )
        }
        if (
            target !== undefined &&
            target - count === this.options.lastReps &&
            this.options.lastReps > 0
        ) {
            cues.push(this.catalog.lastReps(this.options.lastReps))
        }
        return cues
    }

    /** Highest rep with a pre-rendered clip for this program. */
    maxRepClip(): number {
        const reps = this.program.items.map((i) =>
            i.dose.target.type === 'reps' ? i.dose.target.reps : 0
        )
        return Math.min(99, Math.max(30, 2 * Math.max(0, ...reps)))
    }

    /** Every clip this program can play, matching these options (ADR 0005; trial #2, m3). */
    manifest(): ClipSpec[] {
        const items = this.program.items
        const subjects = items.map((i) => ({
            exerciseId: i.exercise.id,
            name: i.exercise.name,
        }))
        return this.catalog.manifest({
            subjects,
            amounts: items.map((i) => i.dose.target),
            restSeconds: [
                ...new Set(
                    items.map((i) => i.dose.restSec).filter((r) => r > 0)
                ),
            ],
            maxSets: Math.max(1, ...items.map((i) => i.dose.sets)),
            maxReps: this.maxRepClip(),
            secondsLeft: [this.options.secondsLeft],
            maxPlannedSets: this.program.totalSets,
        })
    }

    outOfFrame(): VoiceCue {
        return this.catalog.outOfFrame()
    }

    targetReached(): VoiceCue {
        return this.catalog.targetReached()
    }

    cameraFallback(): VoiceCue {
        return this.catalog.cameraFallback()
    }

    setup(cue: SetupCue): VoiceCue {
        return this.catalog.setup(cue)
    }

    moment(moment: CoachMoment): VoiceCue {
        return this.catalog.moment(moment)
    }

    form(cue: FormCue, exerciseId: string): VoiceCue {
        return this.catalog.form(cue, exerciseId)
    }

    /** "3, 2, 1" before a camera set that starts by itself at `endsAt`. */
    handsFreeCountdown(endsAt: number): ScheduledCue[] {
        return this.countdown(endsAt)
    }

    private forPhase(
        phase: RunnerPhase,
        announceStart: boolean
    ): ScheduledCue[] {
        switch (phase.kind) {
            case 'prepare': {
                const subject = this.subject(phase.cursor.item)
                return [
                    ...(announceStart
                        ? [
                              {
                                  at: phase.startedAt,
                                  cue: this.catalog.prepare(subject),
                              },
                          ]
                        : []),
                    ...this.countdown(phase.endsAt),
                ]
            }
            case 'work': {
                const item = this.program.items[phase.cursor.item]
                if (!item) return []
                const start = announceStart
                    ? [
                          {
                              at: phase.startedAt,
                              // A camera set has not started yet: the user still gets
                              // into place, and a "시작" now would be wrong.
                              cue:
                                  item.mode === 'camera'
                                      ? this.catalog.prepare(
                                            this.subject(phase.cursor.item)
                                        )
                                      : this.catalog.setStart(
                                            this.subject(phase.cursor.item),
                                            phase.cursor.set + 1,
                                            item.dose.target
                                        ),
                          },
                      ]
                    : []
                if (phase.endsAt === undefined) return start
                // A pause moves the end, not the logged start: time runs from here.
                const begin = phase.startedAt + (phase.pausedMs ?? 0)
                const seconds = (phase.endsAt - begin) / 1000
                const extra: ScheduledCue[] = []
                if (seconds >= this.options.halfMinSeconds) {
                    extra.push({
                        at: begin + (phase.endsAt - begin) / 2,
                        cue: this.catalog.half(),
                    })
                }
                // "10초 남았어요" only when it is clearly apart from the half cue and the 3-2-1.
                const left = this.options.secondsLeft
                if (left > 3 && seconds - left >= seconds / 2 + 5) {
                    extra.push({
                        at: phase.endsAt - left * 1000,
                        cue: this.catalog.secondsLeft(left),
                    })
                }
                return [...start, ...extra, ...this.countdown(phase.endsAt)]
            }
            case 'rest': {
                const seconds = Math.round(
                    (phase.endsAt - phase.startedAt) / 1000
                )
                const next = this.subjectIfNewExercise(phase)
                return [
                    ...(announceStart
                        ? [
                              {
                                  at: phase.startedAt,
                                  cue: this.catalog.rest(seconds, next),
                              },
                          ]
                        : []),
                    ...this.countdown(phase.endsAt),
                ]
            }
            default:
                return []
        }
    }

    private countdown(endsAt: number): ScheduledCue[] {
        return [3, 2, 1].map((n) => ({
            at: endsAt - n * 1000,
            cue: this.catalog.countdown(n),
        }))
    }

    /** Names the next exercise only when it changes ("다음은 스텝업"). */
    private subjectIfNewExercise(
        phase: Extract<RunnerPhase, { kind: 'rest' }>
    ): CueSubject | undefined {
        return phase.next.set === 0 ? this.subject(phase.next.item) : undefined
    }

    private subject(index: number): CueSubject {
        const item = this.program.items[index]
        return {
            exerciseId: item?.exercise.id ?? 'unknown',
            name: item?.exercise.name ?? '',
        }
    }
}

/** Spoken length of a cue: about 90 ms per character, at least one second. */
const speechMs = (cue: VoiceCue) => Math.max(1000, cue.text.length * 90)

/**
 * Drops countdown numbers that would cut into the phase's own announcement (e.g. "3"
 * at the same instant as "플랭크, 준비."; trial #2, m3).
 */
function withoutOverlaps(cues: ScheduledCue[]): ScheduledCue[] {
    const announcement = cues.find((c) => c.cue.key !== 'countdown')
    if (!announcement) return cues
    const busyUntil = announcement.at + speechMs(announcement.cue)
    return cues.filter((c) => c.cue.key !== 'countdown' || c.at >= busyUntil)
}
