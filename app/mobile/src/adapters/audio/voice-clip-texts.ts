import manifest from '../../../assets/voice/manifest.json'
import type { ClipTexts } from './cue-queue'

const clips: Readonly<Record<string, string>> = manifest.clips

/** The Korean text of each clip id, from the voice manifest (ADR 0005). */
export const voiceClipText: ClipTexts = (clipId) => clips[clipId]
