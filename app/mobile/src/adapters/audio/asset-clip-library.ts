import type { ClipLibrary } from './cue-queue'
import { VOICE_CLIP_ASSETS } from './voice-clip-assets'

/** The bundled clips listed in the generated asset map. */
export class AssetClipLibrary implements ClipLibrary {
    constructor(
        private readonly assets: Readonly<
            Record<string, number>
        > = VOICE_CLIP_ASSETS
    ) {}

    source(clipId: string): number | undefined {
        return this.assets[clipId]
    }

    get size(): number {
        return Object.keys(this.assets).length
    }
}
