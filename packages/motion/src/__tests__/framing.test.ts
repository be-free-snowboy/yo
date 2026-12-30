import { describe, expect, it } from 'vitest'
import { FramingAssessor, FramingMonitor, type PoseFrame } from '..'
import { StepUp, SyntheticPoseStream } from '../testing'

const frame = new SyntheticPoseStream(new StepUp(), { seed: 5 })
    .still(500)
    .frames()
    .at(-1)!

/** The same body, moved, scaled around its centre, or mapped joint by joint. */
const changed = (
    map: (p: { x: number; y: number }) => { x: number; y: number }
): PoseFrame => ({
    ...frame,
    landmarks: frame.landmarks.map((p) => ({ ...p, ...map(p) })),
})

describe('FramingAssessor, standing', () => {
    const assess = (f: PoseFrame) => new FramingAssessor().assess(f).issue

    it('is content with the whole body in the picture', () => {
        expect(assess(frame)).toBeNull()
    })

    it.each([
        [
            'feetOut',
            (p: { x: number; y: number }) => ({ x: p.x, y: p.y + 0.2 }),
        ],
        [
            'headOut',
            (p: { x: number; y: number }) => ({ x: p.x, y: p.y - 0.25 }),
        ],
        [
            'tooFar',
            (p: { x: number; y: number }) => ({
                x: 0.5 + (p.x - 0.5) * 0.35,
                y: 0.5 + (p.y - 0.5) * 0.35,
            }),
        ],
        ['unclear', (p: { x: number; y: number }) => ({ x: p.x, y: 1 - p.y })],
    ] as const)('%s', (issue, map) => {
        expect(assess(changed(map))).toBe(issue)
    })

    it('says nobody is there when nobody is', () => {
        const empty = {
            ...frame,
            landmarks: frame.landmarks.map((p) => ({ ...p, visibility: 0 })),
        }
        expect(assess(empty)).toBe('noPerson')
    })
})

describe('FramingMonitor', () => {
    it('does not change its mind over a single frame', () => {
        const monitor = new FramingMonitor()
        const cut = changed((p) => ({ x: p.x, y: p.y + 0.2 }))
        let t = 0
        const feed = (f: PoseFrame, ms: number) => {
            for (const end = t + ms; t < end; t += 40)
                monitor.update({ ...f, timestampMs: t })
            return monitor.current.issue
        }
        expect(feed(frame, 1500)).toBeNull()
        expect(feed(cut, 80)).toBeNull()
        expect(feed(frame, 500)).toBeNull()
        expect(feed(cut, 1500)).toBe('feetOut')
    })
})
