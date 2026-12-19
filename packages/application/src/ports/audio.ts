import type { ScheduledCue, VoiceCue } from '@yo/coach'

/**
 * Plays pre-rendered voice clips (ADR 0005: system speech stops on a locked iPhone).
 * `schedule` queues cues at absolute instants so the adapter can keep playing in the
 * background; `cancelScheduled` drops every queued cue that has not started yet.
 */
export interface AudioCuePlayer {
    schedule(cues: readonly ScheduledCue[]): Promise<void>
    /** Plays immediately (rep counts, "화면 안으로 들어와 주세요"). */
    playNow(cues: readonly VoiceCue[]): Promise<void>
    cancelScheduled(): Promise<void>
}
