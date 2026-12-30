import type { PoseFrame } from '@yo/motion'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { gunzipSync } from 'node:zlib'

export interface TruthRep {
    /** When the excursion ends, ms from the start of the recording. */
    readonly end: number
    readonly full: boolean
    readonly tag?: 'depth' | 'trunk'
}

export interface Recording {
    readonly ms: number
    readonly reps: readonly TruthRep[]
    /** Frames with wall-clock times from `startMs`. */
    frames(startMs?: number): PoseFrame[]
}

interface Stored {
    readonly ms: number
    readonly aspectRatio: number
    readonly reps: readonly TruthRep[]
    readonly frames: readonly (readonly number[])[]
}

const NOWHERE = { x: 0, y: 0, z: 0, visibility: 0 }

/**
 * Skeletons the real MediaPipe model found in a video of a drawn person
 * (`e2e/pose-lab`). They carry the model's own noise and mistakes, which the ideal
 * streams of `@yo/motion/testing` cannot.
 */
export function recording(
    name: string,
    model: 'lite' | 'full' = 'lite'
): Recording {
    const path = fileURLToPath(
        new URL(
            `../pose-lab/recordings/${name}.${model}.json.gz`,
            import.meta.url
        )
    )
    const stored = JSON.parse(
        gunzipSync(readFileSync(path)).toString()
    ) as Stored
    return {
        ms: stored.ms,
        reps: stored.reps,
        frames: (startMs = 0) =>
            stored.frames.map((row) => {
                const [t = 0, inferenceMs = 0, ...values] = row
                return {
                    timestampMs: startMs + t,
                    aspectRatio: stored.aspectRatio,
                    inferenceMs,
                    landmarks: Array.from({ length: 33 }, (_, i) =>
                        values.length === 0
                            ? NOWHERE
                            : {
                                  x: (values[i * 4] ?? 0) / 1e4,
                                  y: (values[i * 4 + 1] ?? 0) / 1e4,
                                  z: (values[i * 4 + 2] ?? 0) / 1e4,
                                  visibility: (values[i * 4 + 3] ?? 0) / 100,
                              }
                    ),
                }
            }),
    }
}
