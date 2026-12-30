import type { VoiceCue } from '@yo/coach'

/** Where a clip id comes from: the pre-rendered asset map (ADR 0005). */
export interface ClipLibrary {
    /** The bundled asset for a clip id, or `undefined` when it was not rendered. */
    source(clipId: string): number | undefined
}

/** The Korean text of each clip id (the voice manifest), for the speech fallback. */
export type ClipTexts = (clipId: string) => string | undefined

/** What the player plays next: a rendered clip, or the text of unrendered ones. */
export type Playable =
    | { readonly kind: 'clip'; readonly source: number }
    | { readonly kind: 'speech'; readonly text: string }

/**
 * The order in which spoken cues are played. Pure (no audio), so the rules are tested:
 *
 * - Clips of one cue play back to back, in order.
 * - A `high` cue (countdown, rep count, finish) drops every queued `normal` cue that has
 *   not started — a stale "절반 지났어요" must never delay "3, 2, 1".
 * - Clips that were never rendered are remembered and, when their text is known, spoken
 *   by the system voice instead: consecutive ones as one sentence, so a
 *   build made before the clips were rendered still coaches aloud. Without text they
 *   are skipped, never stalling the rest of the workout.
 */
export class CueQueue {
    private readonly queue: { clip: string; priority: VoiceCue['priority'] }[] =
        []
    private readonly missingIds = new Set<string>()

    constructor(
        private readonly library: ClipLibrary,
        private readonly texts: ClipTexts = () => undefined
    ) {}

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

    /** The next thing to play: a rendered clip, or the joined text of missing ones. */
    next(): Playable | undefined {
        const words: string[] = []
        for (;;) {
            const item = this.queue[0]
            if (!item) break
            const source = this.library.source(item.clip)
            if (source !== undefined) {
                if (words.length > 0) break
                this.queue.shift()
                return { kind: 'clip', source }
            }
            this.queue.shift()
            this.missingIds.add(item.clip)
            const text = this.texts(item.clip)
            if (text !== undefined) words.push(text)
        }
        return words.length > 0
            ? { kind: 'speech', text: words.join(' ') }
            : undefined
    }

    clear(): void {
        this.queue.length = 0
    }
}
