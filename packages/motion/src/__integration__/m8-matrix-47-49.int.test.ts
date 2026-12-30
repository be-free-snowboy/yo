import { describe, expect, it } from 'vitest'
import { M8_FAST, honesty, m8Cases, runM8 } from './m8-matrix'

/**
 * Trial #5, M8: the Chief Justice's matrix (seven scripts, boxes 8–25 cm, three
 * torsos, σ 0.006–0.015), seeds 47–49 at 24 fps. The 13 seeds are split over four
 * files so that Vitest runs them in parallel; see `m8-matrix.ts`.
 */
describe('M8 matrix — seeds 47–49, 24 fps', () => {
    for (const seed of [47, 48, 49])
        it(
            `seed ${seed}: never more reps than were made`,
            { timeout: 180_000 },
            () => {
                const h = honesty(runM8(m8Cases([seed], M8_FAST)))
                expect(h.over).toEqual([])
                expect(
                    h.exactShare,
                    JSON.stringify(h.tally)
                ).toBeGreaterThanOrEqual(0.75)
                expect(
                    h.cameraShare,
                    JSON.stringify(h.tally)
                ).toBeGreaterThanOrEqual(0.75)
            }
        )
})
