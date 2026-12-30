import type { AudioCuePlayer } from '@yo/application'
import type { ScheduledCue, VoiceCue } from '@yo/coach'
import {
    createAudioPlayer,
    setAudioModeAsync,
    type AudioPlayer,
} from 'expo-audio'
import * as Speech from 'expo-speech'
import { Platform } from 'react-native'
import { AssetClipLibrary } from './asset-clip-library'
import {
    CueQueue,
    type ClipLibrary,
    type ClipTexts,
    type Playable,
} from './cue-queue'
import { CueTimeline, systemTimer, type Timer } from './cue-timeline'
import { voiceClipText } from './voice-clip-texts'

/** Longest a single clip may take before the queue moves on (a stuck player). */
const CLIP_TIMEOUT_MS = 8000
/** Spoken fallback: a generous time per character before the queue moves on. */
const SPEECH_MS_PER_CHAR = 250
/** The silent loop that keeps the audio session (and the timeline) alive when locked. */
const KEEP_ALIVE_CLIP = 'sfx.silence'

/**
 * Voice coaching over expo-audio with pre-rendered clips (ADR 0005), so cues keep
 * playing on a locked iPhone where system speech stops.
 *
 * - Background: `shouldPlayInBackground` plus a silent looping clip while cues are
 *   scheduled, so iOS keeps the app's audio session — and the cue timer — running with
 *   the screen off. On Android the player is also the lock-screen media session, which
 *   Android requires for audio beyond ~3 minutes in the background (spec).
 * - Order and priority: `CueQueue`; timing: `CueTimeline`.
 * - A clip that was not rendered yet is spoken by the system voice (expo-speech) from
 *   the manifest text. That keeps a development build coaching aloud; rendered clips
 *   stay the production path, because system speech may stop on a locked iPhone.
 */
export class ExpoAudioCuePlayer implements AudioCuePlayer {
    private readonly queue: CueQueue
    private readonly timeline: CueTimeline
    private voice: AudioPlayer | undefined
    private keepAlive: AudioPlayer | undefined
    private playing = false
    private configured: Promise<void> | undefined

    constructor(
        private readonly library: ClipLibrary = new AssetClipLibrary(),
        timer: Timer = systemTimer,
        texts: ClipTexts = voiceClipText
    ) {
        this.queue = new CueQueue(library, texts)
        this.timeline = new CueTimeline((cue) => this.enqueue(cue), timer)
    }

    /** Clip ids the workout asked for that were never rendered. */
    get missingClips(): readonly string[] {
        return this.queue.missing
    }

    async schedule(cues: readonly ScheduledCue[]): Promise<void> {
        if (cues.length === 0) return
        await this.configure()
        this.timeline.add(cues)
        this.holdSession(true)
    }

    async playNow(cues: readonly VoiceCue[]): Promise<void> {
        if (cues.length === 0) return
        await this.configure()
        for (const cue of cues) this.enqueue(cue)
    }

    async cancelScheduled(): Promise<void> {
        this.timeline.clear()
        this.holdSession(false)
    }

    private enqueue(cue: VoiceCue): void {
        this.queue.push(cue)
        void this.drain()
        if (this.timeline.size === 0 && cue.key === 'finish')
            this.holdSession(false)
    }

    private async drain(): Promise<void> {
        if (this.playing) return
        this.playing = true
        try {
            for (
                let item = this.queue.next();
                item !== undefined;
                item = this.queue.next()
            )
                await this.play(item)
        } finally {
            this.playing = false
        }
    }

    private play(item: Playable): Promise<void> {
        return item.kind === 'clip'
            ? this.playClip(item.source)
            : this.speak(item.text)
    }

    private speak(text: string): Promise<void> {
        return new Promise<void>((resolve) => {
            const done = () => {
                clearTimeout(guard)
                resolve()
            }
            const guard = setTimeout(
                done,
                Math.max(CLIP_TIMEOUT_MS, text.length * SPEECH_MS_PER_CHAR)
            )
            try {
                Speech.speak(text, {
                    language: 'ko-KR',
                    onDone: done,
                    onStopped: done,
                    onError: done,
                })
            } catch {
                done()
            }
        })
    }

    private playClip(source: number): Promise<void> {
        const player = (this.voice ??= createAudioPlayer(null))
        return new Promise<void>((resolve) => {
            const done = () => {
                clearTimeout(guard)
                subscription.remove()
                resolve()
            }
            const guard = setTimeout(done, CLIP_TIMEOUT_MS)
            const subscription = player.addListener(
                'playbackStatusUpdate',
                (status) => {
                    if (status.didJustFinish) done()
                }
            )
            try {
                player.replace(source)
                player.play()
            } catch {
                done()
            }
        })
    }

    private holdSession(active: boolean): void {
        const silence = this.library.source(KEEP_ALIVE_CLIP)
        if (silence === undefined) return
        if (active) {
            if (!this.keepAlive) {
                this.keepAlive = createAudioPlayer(silence)
                this.keepAlive.loop = true
                this.keepAlive.volume = 0
                if (Platform.OS === 'android')
                    this.keepAlive.setActiveForLockScreen(true, {
                        title: 'Yo',
                        artist: '운동 중',
                    })
            }
            this.keepAlive.play()
        } else if (this.keepAlive) {
            this.keepAlive.pause()
            if (Platform.OS === 'android')
                this.keepAlive.setActiveForLockScreen(false)
        }
    }

    private configure(): Promise<void> {
        this.configured ??= setAudioModeAsync({
            playsInSilentMode: true,
            shouldPlayInBackground: true,
            // Android's lock-screen session requires exclusive focus (expo-audio docs).
            interruptionMode:
                Platform.OS === 'android' ? 'doNotMix' : 'duckOthers',
        }).catch(() => undefined)
        return this.configured
    }
}
