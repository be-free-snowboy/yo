import { describe, expect, it } from 'vitest'
import { M8_FAST, M8_SLOW, honesty, m8Cases, runM8 } from './m8-matrix'

/**
 * Trial #5, M8: the Chief Justice's matrix (seven scripts, boxes 8–25 cm, three
 * torsos, σ 0.006–0.015), seed 50 at 24 fps and seeds 51–53 on a slow phone (15 fps,
 * 10 % of frames dropped). The 13 seeds are split over four files so that Vitest runs
 * them in parallel; see `m8-matrix.ts`.
 */
describe('M8 matrix — seed 50 at 24 fps, seeds 51–53 at 15 fps', () => {
    it('seed 50: never more reps than were made', { timeout: 180_000 }, () => {
        const h = honesty(runM8(m8Cases([50], M8_FAST)))
        expect(h.over).toEqual([])
        expect(h.exactShare, JSON.stringify(h.tally)).toBeGreaterThanOrEqual(
            0.75
        )
        expect(h.cameraShare, JSON.stringify(h.tally)).toBeGreaterThanOrEqual(
            0.75
        )
    })
    for (const seed of [51, 52, 53])
        it(
            `seed ${seed} at 15 fps, 10 % dropped: never more reps than were made`,
            { timeout: 180_000 },
            () => {
                const h = honesty(runM8(m8Cases([seed], M8_SLOW)))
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
