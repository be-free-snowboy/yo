import type { Cursor, SetOutcome } from '@yo/coach'
import type { SessionId } from '@yo/domain'

/**
 * The count of the set in progress, saved as it changes. The command journal holds only
 * user commands, so without this a process kill in the middle of a camera or manual set
 * would lose the reps already made. On restart the set is completed with this count.
 */
export interface SetProgress {
    readonly version: 1
    readonly sessionId: SessionId
    readonly cursor: Cursor
    readonly achieved: number
    readonly corrections: number
    readonly countedBy: 'camera' | 'manual'
    readonly startedAt?: number
    /** When the count last changed: the set ends here if the app is killed. */
    readonly at: number
}

const isObject = (v: unknown): v is Record<string, unknown> =>
    typeof v === 'object' && v !== null && !Array.isArray(v)
const isCount = (v: unknown): v is number =>
    typeof v === 'number' && Number.isInteger(v) && v >= 0
const isTime = (v: unknown): v is number =>
    typeof v === 'number' && Number.isFinite(v)

export const SetProgresses = {
    serialize(progress: SetProgress): string {
        return JSON.stringify(progress)
    },

    /** `undefined` for anything that is not a well-formed progress record. */
    parse(raw: string | undefined): SetProgress | undefined {
        if (raw === undefined) return undefined
        let v: unknown
        try {
            v = JSON.parse(raw)
        } catch {
            return undefined
        }
        if (!isObject(v) || v['version'] !== 1 || !isObject(v['cursor']))
            return undefined
        const cursor = v['cursor']
        const ok =
            typeof v['sessionId'] === 'string' &&
            isCount(cursor['item']) &&
            isCount(cursor['set']) &&
            isCount(v['achieved']) &&
            isCount(v['corrections']) &&
            (v['countedBy'] === 'camera' || v['countedBy'] === 'manual') &&
            (v['startedAt'] === undefined || isTime(v['startedAt'])) &&
            isTime(v['at'])
        return ok ? (v as unknown as SetProgress) : undefined
    },

    outcome(progress: SetProgress): SetOutcome {
        return {
            achieved: progress.achieved,
            countedBy: progress.countedBy,
            corrections: progress.corrections,
            ...(progress.startedAt !== undefined
                ? { startedAt: progress.startedAt }
                : {}),
        }
    },
}
