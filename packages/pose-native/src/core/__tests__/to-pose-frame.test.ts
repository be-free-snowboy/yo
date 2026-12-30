import { describe, expect, it } from 'vitest'
import {
    BodyNormalizer,
    HeightSignal,
    effectiveVisibility,
    isCompleteFrame,
    type PoseFrame,
} from '@yo/motion'
import { SeededRandom, StepUp, SyntheticPoseStream } from '@yo/motion/testing'
import {
    POSE_LANDMARK_COUNT,
    RAW_HEADER_LENGTH,
    RAW_POSE_LENGTH,
    RawField,
    RawStatus,
    type RawRotation,
} from '../raw-frame'
import { mirroredLandmarkIndex, toPoseFrame } from '../to-pose-frame'
import { encodeFrame, rawHeader, rawPose } from './raw-helpers'

const LEFT_SHOULDER = 11
const RIGHT_SHOULDER = 12
const LEFT_HIP = 23
const RIGHT_HIP = 24
const LEFT_KNEE = 25
const NOSE = 0

function frameOf(raw: unknown): PoseFrame {
    const conversion = toPoseFrame(raw)
    if (conversion.kind !== 'frame')
        throw new Error(`expected a frame, got ${JSON.stringify(conversion)}`)
    return conversion.frame
}

function landmark(frame: PoseFrame, i: number) {
    const p = frame.landmarks[i]
    if (!p) throw new Error(`no landmark ${i}`)
    return p
}

describe('toPoseFrame — upright, not mirrored', () => {
    it('keeps coordinates and carries timestamp, aspect ratio and inference time', () => {
        const frame = frameOf(
            rawPose({
                timestampMs: 1_766_000_000_123,
                width: 480,
                height: 640,
                inferenceMs: 21.5,
            })
        )
        expect(frame.timestampMs).toBe(1_766_000_000_123)
        expect(frame.aspectRatio).toBeCloseTo(480 / 640, 12)
        expect(frame.inferenceMs).toBe(21.5)
        expect(frame.landmarks).toHaveLength(POSE_LANDMARK_COUNT)
        expect(landmark(frame, 5)).toEqual({
            x: 0.25,
            y: 0.2,
            z: -0.05 + 5 * 0.001,
            visibility: 0.9,
        })
    })

    it('keeps coordinates outside the image (MediaPipe extrapolates occluded joints)', () => {
        const frame = frameOf(
            rawPose({}, () => ({ x: -0.2, y: 1.3, z: 0, visibility: 0.1 }))
        )
        expect(landmark(frame, 0)).toMatchObject({ x: -0.2, y: 1.3 })
    })

    it('clamps visibility into [0, 1]', () => {
        const frame = frameOf(
            rawPose({}, (i) => ({
                x: 0.5,
                y: 0.5,
                z: 0,
                visibility: i === 0 ? 1.0001 : -0.0001,
            }))
        )
        expect(landmark(frame, 0).visibility).toBe(1)
        expect(landmark(frame, 1).visibility).toBe(0)
    })
})

describe('toPoseFrame — device orientation', () => {
    const corner = (rotationCw: RawRotation, u: number, v: number) => {
        const frame = frameOf(
            rawPose({ rotationCw, width: 640, height: 480 }, () => ({
                x: u,
                y: v,
                z: 0,
                visibility: 1,
            }))
        )
        const p = landmark(frame, 0)
        return [p.x, p.y]
    }

    it('turns a 90° clockwise image upright: top-left goes to top-right', () => {
        expect(corner(90, 0, 0)).toEqual([1, 0])
        expect(corner(90, 1, 0)).toEqual([1, 1])
        expect(corner(90, 0, 1)).toEqual([0, 0])
        expect(corner(90, 0.25, 0.1)).toEqual([0.9, 0.25])
    })

    it('turns a 180° image upright', () => {
        expect(corner(180, 0, 0)).toEqual([1, 1])
        expect(corner(180, 0.25, 0.1)).toEqual([0.75, 0.9])
    })

    it('turns a 270° clockwise image upright: top-left goes to bottom-left', () => {
        expect(corner(270, 0, 0)).toEqual([0, 1])
        expect(corner(270, 1, 0)).toEqual([0, 0])
        expect(corner(270, 0.25, 0.1)).toEqual([0.1, 0.75])
    })

    it('swaps width and height for quarter turns only', () => {
        const ratio = (rotationCw: RawRotation) =>
            frameOf(rawPose({ rotationCw, width: 640, height: 480 }))
                .aspectRatio
        expect(ratio(0)).toBeCloseTo(640 / 480, 12)
        expect(ratio(180)).toBeCloseTo(640 / 480, 12)
        expect(ratio(90)).toBeCloseTo(480 / 640, 12)
        expect(ratio(270)).toBeCloseTo(480 / 640, 12)
    })

    it('rescales z to the upright width (MediaPipe z uses the scale of x)', () => {
        const z = (rotationCw: RawRotation) =>
            landmark(
                frameOf(
                    rawPose({ rotationCw, width: 640, height: 480 }, () => ({
                        x: 0.5,
                        y: 0.5,
                        z: 0.3,
                        visibility: 1,
                    }))
                ),
                0
            ).z
        expect(z(0)).toBeCloseTo(0.3, 12)
        expect(z(90)).toBeCloseTo((0.3 * 640) / 480, 12)
    })
})

describe('toPoseFrame — front-camera mirroring', () => {
    it('flips x back and swaps left/right labels', () => {
        const frame = frameOf(
            rawPose({ mirrored: true }, (i) => ({
                x: i === LEFT_SHOULDER ? 0.3 : i === RIGHT_SHOULDER ? 0.6 : 0.5,
                y: i === LEFT_SHOULDER ? 0.2 : 0.4,
                z: 0,
                visibility: i === LEFT_SHOULDER ? 0.8 : 0.7,
            }))
        )
        // What the model called "left" on the mirrored image is the subject's right.
        expect(landmark(frame, RIGHT_SHOULDER)).toEqual({
            x: 0.7,
            y: 0.2,
            z: 0,
            visibility: 0.8,
        })
        expect(landmark(frame, LEFT_SHOULDER).x).toBeCloseTo(0.4, 12)
    })

    it('keeps the nose on its own index', () => {
        const frame = frameOf(
            rawPose({ mirrored: true }, (i) => ({
                x: i === NOSE ? 0.1 : 0.5,
                y: 0.5,
                z: 0,
                visibility: 1,
            }))
        )
        expect(landmark(frame, NOSE).x).toBeCloseTo(0.9, 12)
    })

    it('pairs every side landmark with its mirror, and the pairing is an involution', () => {
        expect(mirroredLandmarkIndex(NOSE)).toBe(NOSE)
        expect(mirroredLandmarkIndex(LEFT_HIP)).toBe(RIGHT_HIP)
        expect(mirroredLandmarkIndex(RIGHT_HIP)).toBe(LEFT_HIP)
        const all = Array.from({ length: POSE_LANDMARK_COUNT }, (_, i) => i)
        expect(
            all.map((i) => mirroredLandmarkIndex(mirroredLandmarkIndex(i)))
        ).toEqual(all)
        // BlazePose numbers left joints odd and right joints even from 11 on.
        const body = all.slice(11)
        expect(body.map((i) => mirroredLandmarkIndex(i) - i)).toEqual(
            body.map((i) => (i % 2 === 1 ? 1 : -1))
        )
    })

    it('applies rotation first, then the mirror in the upright image', () => {
        const frame = frameOf(
            rawPose({ rotationCw: 90, mirrored: true }, () => ({
                x: 0.25,
                y: 0.1,
                z: 0,
                visibility: 1,
            }))
        )
        // 90° cw: (0.25, 0.1) → (0.9, 0.25); mirror: x → 0.1.
        expect(landmark(frame, NOSE).x).toBeCloseTo(0.1, 12)
        expect(landmark(frame, NOSE).y).toBeCloseTo(0.25, 12)
    })
})

describe('toPoseFrame — statuses', () => {
    it('turns a no-pose inference into a complete frame of invisible landmarks', () => {
        const frame = frameOf(
            rawHeader({ status: RawStatus.noPose, timestampMs: 5_000 })
        )
        expect(frame.timestampMs).toBe(5_000)
        expect(isCompleteFrame(frame)).toBe(true)
        expect(frame.landmarks.every((p) => effectiveVisibility(p) === 0)).toBe(
            true
        )
        expect(new BodyNormalizer().normalize(frame)).toBeNull()
    })

    it.each([
        RawStatus.modelMissing,
        RawStatus.landmarkerUnavailable,
        RawStatus.unsupportedFrame,
        RawStatus.inferenceFailed,
    ])('reports native status %i as an issue', (status) => {
        expect(toPoseFrame(rawHeader({ status }))).toEqual({
            kind: 'issue',
            status,
        })
    })

    it('reports an issue even when the header fields are zero (no frame was read)', () => {
        const raw = [1, RawStatus.modelMissing, 0, 0, 0, 0, 0, 0]
        expect(toPoseFrame(raw).kind).toBe('issue')
    })

    it.each([RawStatus.busy, RawStatus.ready])(
        'skips status %i without an issue',
        (status) => {
            expect(toPoseFrame(rawHeader({ status }))).toEqual({
                kind: 'skipped',
            })
        }
    )
})

describe('toPoseFrame — malformed input is rejected, never thrown', () => {
    const reject = (raw: unknown) => {
        const conversion = toPoseFrame(raw)
        return conversion.kind === 'rejected' ? conversion.reason : conversion
    }
    const withField = (field: number, value: unknown) => {
        const raw: unknown[] = rawPose()
        raw[field] = value
        return raw
    }

    it('rejects values that are not arrays', () => {
        for (const raw of [
            undefined,
            null,
            3,
            'pose',
            {},
            new Float64Array(140),
        ])
            expect(reject(raw)).toBe('notAnArray')
    })

    it('rejects an unknown format version', () => {
        expect(reject(withField(RawField.version, 2))).toBe(
            'unsupportedVersion'
        )
        expect(reject(withField(RawField.version, '1'))).toBe(
            'unsupportedVersion'
        )
    })

    it('rejects a truncated header or an unknown status', () => {
        expect(reject([])).toBe('malformedHeader')
        expect(reject(rawHeader().slice(0, RAW_HEADER_LENGTH - 1))).toBe(
            'malformedHeader'
        )
        expect(reject(withField(RawField.status, 42))).toBe('malformedHeader')
        expect(reject(withField(RawField.status, Number.NaN))).toBe(
            'malformedHeader'
        )
    })

    it.each([
        ['NaN timestamp', RawField.timestampMs, Number.NaN],
        ['zero timestamp', RawField.timestampMs, 0],
        ['infinite timestamp', RawField.timestampMs, Number.POSITIVE_INFINITY],
        ['zero width', RawField.width, 0],
        ['negative height', RawField.height, -480],
        ['NaN height', RawField.height, Number.NaN],
        ['negative inference time', RawField.inferenceMs, -1],
        ['NaN inference time', RawField.inferenceMs, Number.NaN],
        ['rotation 45°', RawField.rotationCw, 45],
        ['rotation -90°', RawField.rotationCw, -90],
        ['mirrored 2', RawField.mirrored, 2],
        ['mirrored true', RawField.mirrored, true],
    ])('rejects a header with %s', (_name, field, value) => {
        expect(reject(withField(field, value))).toBe('malformedHeader')
    })

    it('rejects the wrong length for the status', () => {
        expect(reject(rawPose().slice(0, RAW_POSE_LENGTH - 1))).toBe(
            'wrongLength'
        )
        expect(reject([...rawPose(), 0])).toBe('wrongLength')
        expect(reject([...rawHeader({ status: RawStatus.noPose }), 0.5])).toBe(
            'wrongLength'
        )
        expect(reject(rawHeader({ status: RawStatus.pose }))).toBe(
            'wrongLength'
        )
    })

    it.each([
        ['NaN x', 0, Number.NaN],
        ['infinite y', 1, Number.NEGATIVE_INFINITY],
        ['NaN z', 2, Number.NaN],
        ['NaN visibility', 3, Number.NaN],
        ['a string', 0, '0.5'],
        ['null', 1, null],
    ])('rejects a landmark with %s', (_name, offset, value) => {
        const raw: unknown[] = rawPose()
        raw[RAW_HEADER_LENGTH + 17 * 4 + offset] = value
        expect(reject(raw)).toBe('nonFiniteLandmark')
    })

    it('never throws on random garbage', () => {
        const rng = new SeededRandom(7)
        const pick = (): unknown => {
            const r = rng.next()
            if (r < 0.1) return Number.NaN
            if (r < 0.15) return Number.POSITIVE_INFINITY
            if (r < 0.2) return 'x'
            if (r < 0.25) return null
            if (r < 0.3) return 1
            return rng.range(-2, 2)
        }
        for (let n = 0; n < 2_000; n++) {
            const length = Math.floor(rng.range(0, 160))
            const raw = Array.from({ length }, pick)
            if (rng.chance(0.5)) {
                raw[0] = 1
                raw[1] = rng.chance(0.5) ? 0 : 1
            }
            expect(() => toPoseFrame(raw)).not.toThrow()
        }
    })
})

describe('toPoseFrame — round trip through @yo/motion', () => {
    const stream = new SyntheticPoseStream(new StepUp(), { seed: 3 })
        .still(1_000)
        .reps(3, 1_800)
        .still(500)
    const frames = stream.frames(1_766_000_000_000)
    const visible = frames.filter((f) =>
        f.landmarks.some((p) => effectiveVisibility(p) >= 0.5)
    )

    const cases: [RawRotation, boolean][] = [
        [0, false],
        [90, false],
        [180, false],
        [270, false],
        [0, true],
        [90, true],
        [270, true],
    ]

    it.each(cases)(
        'rotation %i°, mirrored %s: decodes to the original frame',
        (rotationCw, mirrored) => {
            for (const original of visible) {
                const decoded = frameOf(
                    encodeFrame(original, rotationCw, mirrored)
                )
                expect(isCompleteFrame(decoded)).toBe(true)
                expect(decoded.timestampMs).toBe(original.timestampMs)
                expect(decoded.aspectRatio).toBeCloseTo(original.aspectRatio, 9)
                for (let i = 0; i < POSE_LANDMARK_COUNT; i++) {
                    const a = landmark(original, i)
                    const b = landmark(decoded, i)
                    expect(b.x).toBeCloseTo(a.x, 9)
                    expect(b.y).toBeCloseTo(a.y, 9)
                    expect(b.z).toBeCloseTo(a.z, 9)
                    expect(b.visibility).toBeCloseTo(a.visibility, 9)
                }
            }
        }
    )

    it('gives the same normalized pose and step-up signal as the original stream', () => {
        const direct = new BodyNormalizer()
        const viaNative = new BodyNormalizer()
        // A one-sided signal: if left and right came back swapped, it would differ.
        const signal = new HeightSignal({
            kind: 'height',
            joints: [LEFT_KNEE],
            side: 'L',
        })
        const rightKnee = new HeightSignal({
            kind: 'height',
            joints: [LEFT_KNEE],
            side: 'R',
        })
        let compared = 0
        let differs = false
        for (const original of visible) {
            const a = direct.normalize(original)
            const b = viaNative.normalize(
                frameOf(encodeFrame(original, 90, true))
            )
            expect(b === null).toBe(a === null)
            if (!a || !b) continue
            compared += 1
            expect(b.hipElevation).toBeCloseTo(a.hipElevation, 6)
            expect(b.torsoLength).toBeCloseTo(a.torsoLength, 6)
            const sa = signal.extract(a)
            const sb = signal.extract(b)
            expect(sb === null).toBe(sa === null)
            expect(sb ?? 0).toBeCloseTo(sa ?? 0, 6)
            // Guard against a vacuous test: the right knee moves differently.
            const right = rightKnee.extract(a)
            if (sa !== null && right !== null && Math.abs(right - sa) > 0.05)
                differs = true
        }
        expect(compared).toBeGreaterThan(50)
        expect(differs).toBe(true)
    })
})
