import type { VoiceCue } from '@yo/coach'

/** Where a clip id comes from: the pre-rendered asset map (ADR 0005). */
export interface ClipLibrary {
    /** The bundled asset for a clip id, or `undefined` when it was not rendered. */
    source(clipId: string): number | undefined
}

/**
 * The order in which spoken cues are played. Pure (no audio), so the rules are tested:
 *
 * - Clips of one cue play back to back, in order.
 * - A `high` cue (countdown, rep count, finish) drops every queued `normal` cue that has
 *   not started — a stale "절반 지났어요" must never delay "3, 2, 1".
 * - Clips that were never rendered are skipped and remembered, so a missing file costs
 *   one silent clip, never the rest of the workout.
 */
export class CueQueue {
    private readonly queue: { clip: string; priority: VoiceCue['priority'] }[] =
        []
    private readonly missingIds = new Set<string>()

    constructor(private readonly library: ClipLibrary) {}

    get isEmpty(): boolean {
        return this.queue.length === 0
    }

    /** Clip ids requested but absent from the asset map (diagnostics). */
    get missing(): readonly string[] {
        return [...this.missingIds]
    }

    push(cue: VoiceCue): void {
        if (cue.priority === 'high') {
            for (let i = this.queue.length - 1; i >= 0; i--)
                if (this.queue[i]?.priority === 'normal')
                    this.queue.splice(i, 1)
        }
        for (const clip of cue.clips)
            this.queue.push({ clip, priority: cue.priority })
    }

    /** The next playable asset, skipping clips that were not rendered. */
    next(): number | undefined {
        for (;;) {
            const item = this.queue.shift()
            if (!item) return undefined
            const source = this.library.source(item.clip)
            if (source !== undefined) return source
            this.missingIds.add(item.clip)
        }
    }

    clear(): void {
        this.queue.length = 0
    }
}
