import type { CountingMode, Dose, SetOutcome } from '@yo/coach'
import type { ExerciseId, SessionId, SetPieceId, Target } from '@yo/domain'

/** One item of the program as it was started (today's dose, not the goal). */
export interface JournalItem {
    readonly exerciseId: ExerciseId
    readonly setPieceId: SetPieceId
    readonly mode: CountingMode
    readonly dose: Dose
    readonly adjustment?: string
}

/** A user command (or the start) at the instant it happened. */
export type JournalCommand =
    | { readonly type: 'start'; readonly at: number }
    | {
          readonly type: 'completeSet'
          readonly at: number
          readonly outcome: SetOutcome
      }
    | {
          readonly type: 'skip' | 'pause' | 'resume' | 'end'
          readonly at: number
      }

/**
 * Everything needed to rebuild a running workout after the app was killed: the program
 * that was started and every command since. `WorkoutRunner` is a deterministic function
 * of these, so replaying them and then catching up to the wall clock (invariant 6)
 * restores the exact state — including timed sets that elapsed meanwhile.
 */
export interface WorkoutJournal {
    readonly version: 1
    readonly sessionId: SessionId
    readonly prepareMs: number
    readonly items: readonly JournalItem[]
    readonly commands: readonly JournalCommand[]
    /**
     * This workout's own choices on the run screen, which outlive a kill (final trial,
     * F5): the voice toggle (absent: the 설정 preference) and tap counting for camera
     * sets (`countByHand`). Optional, so journals written before them still parse.
     */
    readonly voice?: boolean
    readonly handCounting?: boolean
}

const isObject = (v: unknown): v is Record<string, unknown> =>
    typeof v === 'object' && v !== null && !Array.isArray(v)
const isFiniteNumber = (v: unknown): v is number =>
    typeof v === 'number' && Number.isFinite(v)

function isTarget(v: unknown): v is Target {
    if (!isObject(v)) return false
    return (
        (v['type'] === 'reps' && isFiniteNumber(v['reps'])) ||
        (v['type'] === 'time' && isFiniteNumber(v['seconds']))
    )
}

function isItem(v: unknown): v is JournalItem {
    if (!isObject(v) || !isObject(v['dose'])) return false
    const dose = v['dose']
    return (
        typeof v['exerciseId'] === 'string' &&
        typeof v['setPieceId'] === 'string' &&
        (v['mode'] === 'camera' ||
            v['mode'] === 'manual' ||
            v['mode'] === 'timer') &&
        isFiniteNumber(dose['sets']) &&
        isFiniteNumber(dose['restSec']) &&
        isTarget(dose['target']) &&
        (v['adjustment'] === undefined || typeof v['adjustment'] === 'string')
    )
}

function isCommand(v: unknown): v is JournalCommand {
    if (!isObject(v) || !isFiniteNumber(v['at'])) return false
    switch (v['type']) {
        case 'start':
        case 'skip':
        case 'pause':
        case 'resume':
        case 'end':
            return true
        case 'completeSet': {
            const o = v['outcome']
            return (
                isObject(o) &&
                isFiniteNumber(o['achieved']) &&
                (o['countedBy'] === 'camera' || o['countedBy'] === 'manual')
            )
        }
        default:
            return false
    }
}

/** Journal ⇄ settings text. Parsing is defensive: a damaged journal is `undefined`. */
export const WorkoutJournals = {
    serialize(journal: WorkoutJournal): string {
        return JSON.stringify(journal)
    },
    parse(text: string | undefined): WorkoutJournal | undefined {
        if (text === undefined) return undefined
        let value: unknown
        try {
            value = JSON.parse(text)
        } catch {
            return undefined
        }
        if (
            !isObject(value) ||
            value['version'] !== 1 ||
            typeof value['sessionId'] !== 'string' ||
            !isFiniteNumber(value['prepareMs']) ||
            !Array.isArray(value['items']) ||
            !Array.isArray(value['commands']) ||
            !value['items'].every(isItem) ||
            !value['commands'].every(isCommand) ||
            (value['voice'] !== undefined &&
                typeof value['voice'] !== 'boolean') ||
            (value['handCounting'] !== undefined &&
                typeof value['handCounting'] !== 'boolean')
        )
            return undefined
        return value as unknown as WorkoutJournal
    },
    append(journal: WorkoutJournal, command: JournalCommand): WorkoutJournal {
        return { ...journal, commands: [...journal.commands, command] }
    },
} as const
