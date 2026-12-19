import { describe, expect, it } from 'vitest'
import { Landmark as L } from '@yo/domain'
import {
    AngleSignal,
    BodyNormalizer,
    DistanceSignal,
    HeightSignal,
    NormalizedPoses,
    OneEuroFilter,
    SignalExtractorFactory,
    isCompleteFrame,
} from '../index'
import { frame } from './helpers'

describe('BodyNormalizer', () => {
    it('centers on the hips, scales by torso length and points y up', () => {
        const pose = new BodyNormalizer().normalize(frame(0))!
        expect(pose.torsoLength).toBeCloseTo(0.2)
        expect(NormalizedPoses.y(pose, L.LEFT_SHOULDER)).toBeCloseTo(1)
        expect(NormalizedPoses.y(pose, L.LEFT_KNEE)).toBeCloseTo(-1)
        expect(NormalizedPoses.x(pose, L.LEFT_HIP)).toBeCloseTo(0)
        expect(pose.hipElevation).toBeCloseTo(2.5)
        expect(NormalizedPoses.visible(pose, L.LEFT_HIP)).toBe(true)
    })

    it('uses the aspect ratio so horizontal distances are true', () => {
        const wide = frame(0, { [L.LEFT_KNEE]: { x: 0.6, y: 0.5 } }, 2)
        const pose = new BodyNormalizer().normalize(wide)!
        expect(NormalizedPoses.x(pose, L.LEFT_KNEE)).toBeCloseTo(
            (0.1 * 2) / 0.2
        )
    })

    it('rejects frames without torso anchors, tiny bodies or wrong shapes', () => {
        const n = new BodyNormalizer()
        expect(
            n.normalize(frame(0, { [L.LEFT_HIP]: { visibility: 0.1 } }))
        ).toBeNull()
        expect(
            n.normalize(
                frame(0, {
                    [L.LEFT_SHOULDER]: { y: 0.49 },
                    [L.RIGHT_SHOULDER]: { y: 0.49 },
                })
            )
        ).toBeNull()
        expect(n.normalize({ ...frame(0), landmarks: [] })).toBeNull()
        expect(isCompleteFrame({ ...frame(0), aspectRatio: 0 })).toBe(false)
    })

    it('averages the first frames evenly, then smooths slowly (trial #5, M8)', () => {
        const n = new BodyNormalizer()
        const torso = (t: number, shoulderY: number) =>
            n.normalize(
                frame(t, {
                    [L.LEFT_SHOULDER]: { y: shoulderY },
                    [L.RIGHT_SHOULDER]: { y: shoulderY },
                })
            )!.torsoLength
        expect(torso(0, 0.3)).toBeCloseTo(0.2)
        expect(torso(1, 0.1)).toBeCloseTo(0.3) // mean of 0.2 and 0.4
        expect(torso(2, 0.3)).toBeCloseTo(0.8 / 3)
        for (let t = 3; t < 600; t++) torso(t, 0.3)
        // Settled at 0.2, one deviant frame moves the scale by 2 % of the deviation.
        expect(torso(600, 0.1)).toBeCloseTo(0.2 + 0.02 * 0.2, 5)
    })

    it('smooths the torso scale between frames and can reset', () => {
        const n = new BodyNormalizer({ scaleSmoothing: 0.5 })
        n.normalize(frame(0))
        const zoomed = n.normalize(
            frame(1, {
                [L.LEFT_SHOULDER]: { y: 0.1 },
                [L.RIGHT_SHOULDER]: { y: 0.1 },
            })
        )!
        expect(zoomed.torsoLength).toBeCloseTo(0.3)
        n.reset()
        expect(
            n.normalize(
                frame(2, {
                    [L.LEFT_SHOULDER]: { y: 0.1 },
                    [L.RIGHT_SHOULDER]: { y: 0.1 },
                })
            )!.torsoLength
        ).toBeCloseTo(0.4)
    })
})

describe('signals', () => {
    const pose = (overrides: Parameters<typeof frame>[1] = {}) =>
        new BodyNormalizer().normalize(frame(0, overrides))!

    it('measures joint angles in degrees', () => {
        const knee = new AngleSignal({
            kind: 'angle',
            joints: [L.LEFT_HIP, L.LEFT_KNEE, L.LEFT_ANKLE],
            side: 'L',
        })
        expect(knee.extract(pose())).toBeCloseTo(180)
        expect(
            knee.extract(pose({ [L.LEFT_ANKLE]: { x: 0.7, y: 0.7 } }))
        ).toBeCloseTo(90)
        expect(knee.requiredJoints()).toEqual([
            L.LEFT_HIP,
            L.LEFT_KNEE,
            L.LEFT_ANKLE,
        ])
        expect(knee.naturalScale).toBe(90)
        // Degenerate geometry (two joints on top of each other) yields no value.
        expect(
            knee.extract(pose({ [L.LEFT_ANKLE]: { x: 0.5, y: 0.7 } }))
        ).toBeNull()
    })

    it('mirrors to the right side and averages visible sides', () => {
        const avg = new AngleSignal({
            kind: 'angle',
            joints: [L.LEFT_HIP, L.LEFT_KNEE, L.LEFT_ANKLE],
            side: 'avg',
        })
        expect(avg.requiredJoints().toSorted((a, b) => a - b)).toEqual([
            23, 24, 25, 26, 27, 28,
        ])
        const bent = pose({ [L.RIGHT_ANKLE]: { x: 0.7, y: 0.7 } })
        expect(avg.extract(bent)).toBeCloseTo(135)
        expect(
            avg.extract(
                pose({ [L.RIGHT_ANKLE]: { x: 0.7, y: 0.7, visibility: 0.1 } })
            )
        ).toBeCloseTo(180)
        const right = new AngleSignal({
            kind: 'angle',
            joints: [L.LEFT_HIP, L.LEFT_KNEE, L.LEFT_ANKLE],
            side: 'R',
        })
        expect(right.extract(bent)).toBeCloseTo(90)
        expect(
            avg.extract(
                pose({
                    [L.LEFT_KNEE]: { visibility: 0 },
                    [L.RIGHT_KNEE]: { visibility: 0 },
                })
            )
        ).toBeNull()
    })

    it('measures absolute height and distance in torso lengths', () => {
        const hips = new HeightSignal({
            kind: 'height',
            joints: [L.LEFT_HIP],
            side: 'avg',
        })
        expect(hips.extract(pose())).toBeCloseTo(2.5)
        const knees = new HeightSignal({
            kind: 'height',
            joints: [L.LEFT_KNEE],
            side: 'avg',
        })
        expect(knees.extract(pose())).toBeCloseTo(1.5)
        const dist = new DistanceSignal({
            kind: 'distance',
            joints: [L.LEFT_HIP, L.LEFT_ANKLE],
            side: 'L',
        })
        expect(dist.extract(pose())).toBeCloseTo(2)
        expect(dist.naturalScale).toBe(1)
        expect(hips.naturalScale).toBe(0.5)
    })

    it('factory builds extractors and knows which need a baseline', () => {
        const f = new SignalExtractorFactory()
        expect(
            f.create({ kind: 'distance', joints: [1, 2], side: 'L' })
        ).toBeInstanceOf(DistanceSignal)
        expect(() =>
            f.create({ kind: 'speed' as never, joints: [1], side: 'L' })
        ).toThrow(/No extractor/)
        expect(
            SignalExtractorFactory.needsBaseline({
                kind: 'height',
                joints: [23],
                side: 'avg',
            })
        ).toBe(true)
        expect(
            SignalExtractorFactory.needsBaseline({
                kind: 'angle',
                joints: [1, 2, 3],
                side: 'avg',
            })
        ).toBe(false)
    })
})

describe('OneEuroFilter', () => {
    it('passes the first value and smooths jitter at rest', () => {
        const f = new OneEuroFilter()
        expect(f.filter(1, 0)).toBe(1)
        let out = 1
        for (let i = 1; i <= 30; i++)
            out = f.filter(1 + (i % 2 === 0 ? 0.05 : -0.05), i * 33)
        expect(Math.abs(out - 1)).toBeLessThan(0.03)
    })

    it('follows fast motion with little lag', () => {
        const f = new OneEuroFilter()
        let out = 0
        for (let i = 0; i <= 15; i++) out = f.filter(i * 0.2, i * 33)
        expect(out).toBeGreaterThan(2.5)
    })

    it('ignores non-increasing timestamps and resets', () => {
        const f = new OneEuroFilter()
        f.filter(1, 10)
        expect(f.filter(5, 10)).toBe(1)
        expect(f.filter(5, 5)).toBe(1)
        f.reset()
        expect(f.filter(3, 0)).toBe(3)
    })
})
