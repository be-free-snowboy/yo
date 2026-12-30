import { afterEach, describe, expect, it } from 'vitest'
import type { PoseSource } from '@yo/application'
import type { PoseFrame } from '@yo/motion'
import { PoseFrameBus } from '../frame-bus'
import { createPoseSource, defaultPoseBus } from '../pose-source'
import { RawStatus } from '../raw-frame'
import { rawHeader, rawPose } from './raw-helpers'

function recorder() {
    const frames: PoseFrame[] = []
    return { frames, onFrame: (frame: PoseFrame) => frames.push(frame) }
}

const at = (timestampMs: number) => rawPose({ timestampMs })

describe('createPoseSource — lifecycle', () => {
    it('implements the application PoseSource port', () => {
        const source: PoseSource = createPoseSource({ bus: new PoseFrameBus() })
        expect(typeof source.start).toBe('function')
        expect(typeof source.stop).toBe('function')
    })

    it('delivers frames only between start and stop', async () => {
        const bus = new PoseFrameBus()
        const source = createPoseSource({ bus })
        const { frames, onFrame } = recorder()

        expect(bus.publish(at(1_000), bus.getSnapshot().session)).toBe('stale')
        expect(source.isRunning).toBe(false)

        await source.start(onFrame)
        expect(source.isRunning).toBe(true)
        expect(bus.getSnapshot().running).toBe(true)
        expect(bus.publish(at(2_000), bus.getSnapshot().session)).toBe(
            'delivered'
        )

        await source.stop()
        expect(source.isRunning).toBe(false)
        expect(bus.getSnapshot().running).toBe(false)
        expect(bus.publish(at(3_000), bus.getSnapshot().session)).toBe('stale')

        expect(frames.map((f) => f.timestampMs)).toEqual([2_000])
        expect(bus.stats.delivered).toBe(1)
        expect(bus.stats.stale).toBe(2)
    })

    it('drops results captured in an earlier session, even after a restart', async () => {
        const bus = new PoseFrameBus()
        const source = createPoseSource({ bus })
        const { frames, onFrame } = recorder()

        await source.start(onFrame)
        const first = bus.getSnapshot().session
        await source.stop()
        await source.start(onFrame)
        const second = bus.getSnapshot().session

        expect(second).toBeGreaterThan(first)
        // A result still in flight from the first set arrives late.
        expect(bus.publish(at(1_000), first)).toBe('stale')
        expect(bus.publish(at(2_000), second)).toBe('delivered')
        expect(frames.map((f) => f.timestampMs)).toEqual([2_000])
    })

    it('starts again after a stop with a fresh timestamp history', async () => {
        const bus = new PoseFrameBus()
        const source = createPoseSource({ bus })
        const { frames, onFrame } = recorder()

        await source.start(onFrame)
        bus.publish(at(5_000), bus.getSnapshot().session)
        await source.stop()
        await source.start(onFrame)
        // The wall clock may have been corrected backwards during the rest.
        expect(bus.publish(at(4_000), bus.getSnapshot().session)).toBe(
            'delivered'
        )
        expect(frames).toHaveLength(2)
    })

    it('is idempotent: stop before start, double stop, double start', async () => {
        const bus = new PoseFrameBus()
        const source = createPoseSource({ bus })
        const a = recorder()
        const b = recorder()

        await source.stop()
        expect(bus.getSnapshot()).toMatchObject({ running: false, session: 0 })

        await source.start(a.onFrame)
        await source.start(b.onFrame)
        expect(source.isRunning).toBe(true)
        bus.publish(at(1_000), bus.getSnapshot().session)
        expect(a.frames).toHaveLength(0)
        expect(b.frames).toHaveLength(1)

        await source.stop()
        const after = bus.getSnapshot().session
        await source.stop()
        expect(bus.getSnapshot().session).toBe(after)
    })
})

describe('createPoseSource — one active subscriber', () => {
    it('a second source takes over; the first stops receiving and cannot stop it', async () => {
        const bus = new PoseFrameBus()
        const first = createPoseSource({ bus })
        const second = createPoseSource({ bus })
        const a = recorder()
        const b = recorder()

        await first.start(a.onFrame)
        bus.publish(at(1_000), bus.getSnapshot().session)
        await second.start(b.onFrame)
        expect(first.isRunning).toBe(false)
        expect(second.isRunning).toBe(true)
        bus.publish(at(2_000), bus.getSnapshot().session)

        await first.stop()
        expect(second.isRunning).toBe(true)
        expect(bus.getSnapshot().running).toBe(true)
        bus.publish(at(3_000), bus.getSnapshot().session)

        expect(a.frames.map((f) => f.timestampMs)).toEqual([1_000])
        expect(b.frames.map((f) => f.timestampMs)).toEqual([2_000, 3_000])
    })

    it('uses the shared default bus when none is given', async () => {
        const source = createPoseSource()
        const { frames, onFrame } = recorder()
        await source.start(onFrame)
        expect(defaultPoseBus.getSnapshot().running).toBe(true)
        defaultPoseBus.publish(at(1_000), defaultPoseBus.getSnapshot().session)
        await source.stop()
        expect(defaultPoseBus.getSnapshot().running).toBe(false)
        expect(frames).toHaveLength(1)
    })
})

describe('PoseFrameBus — delivery rules', () => {
    let bus = new PoseFrameBus()
    let delivered: PoseFrame[] = []
    const start = () => {
        bus = new PoseFrameBus()
        delivered = []
        bus.attach({}, (frame) => delivered.push(frame))
        return bus.getSnapshot().session
    }

    afterEach(() => {
        delivered = []
    })

    it('drops frames whose timestamp does not increase', () => {
        const session = start()
        expect(bus.publish(at(2_000), session)).toBe('delivered')
        expect(bus.publish(at(2_000), session)).toBe('outOfOrder')
        expect(bus.publish(at(1_999), session)).toBe('outOfOrder')
        expect(bus.publish(at(2_001), session)).toBe('delivered')
        expect(bus.stats.outOfOrder).toBe(2)
        expect(delivered).toHaveLength(2)
    })

    it('delivers no-pose inferences as frames (they count toward the 10 Hz gate)', () => {
        const session = start()
        expect(
            bus.publish(
                rawHeader({ status: RawStatus.noPose, timestampMs: 9_000 }),
                session
            )
        ).toBe('delivered')
        expect(delivered[0]?.landmarks.every((p) => p.visibility === 0)).toBe(
            true
        )
    })

    it('counts rejected input and remembers why, without delivering it', () => {
        const session = start()
        const bad = rawPose({ timestampMs: 1_000 })
        bad[20] = Number.NaN
        expect(bus.publish(bad, session)).toBe('rejected')
        expect(bus.publish('garbage', session)).toBe('rejected')
        expect(bus.stats).toMatchObject({
            rejected: 2,
            lastRejectReason: 'notAnArray',
        })
        expect(delivered).toHaveLength(0)
    })

    it('ignores busy results', () => {
        const session = start()
        expect(
            bus.publish(rawHeader({ status: RawStatus.busy }), session)
        ).toBe('skipped')
        expect(bus.getSnapshot().issue).toBeNull()
    })

    it('raises native issues and clears them with the next delivered frame', () => {
        const session = start()
        const seen: (string | null)[] = []
        bus.subscribe(() => seen.push(bus.getSnapshot().issue))

        bus.publish(rawHeader({ status: RawStatus.modelMissing }), session)
        bus.publish(rawHeader({ status: RawStatus.modelMissing }), session)
        expect(bus.getSnapshot().issue).toBe('modelMissing')
        bus.publish(rawHeader({ status: RawStatus.inferenceFailed }), session)
        bus.publish(at(1_000), session)

        expect(seen).toEqual(['modelMissing', 'inferenceFailed', null])
    })

    it('maps every native issue status', () => {
        const session = start()
        const issue = (status: number) => {
            bus.publish(rawHeader({ status: status as 2 }), session)
            return bus.getSnapshot().issue
        }
        expect(issue(RawStatus.modelMissing)).toBe('modelMissing')
        expect(issue(RawStatus.landmarkerUnavailable)).toBe(
            'landmarkerUnavailable'
        )
        expect(issue(RawStatus.unsupportedFrame)).toBe('unsupportedFrame')
        expect(issue(RawStatus.inferenceFailed)).toBe('inferenceFailed')
    })

    it('notifies listeners on start, stop and issues, and stops after unsubscribe', () => {
        const local = new PoseFrameBus()
        let calls = 0
        const unsubscribe = local.subscribe(() => {
            calls += 1
        })
        const owner = {}
        local.attach(owner, () => {})
        local.reportIssue('cameraUnavailable')
        local.reportIssue('cameraUnavailable')
        local.detach(owner)
        expect(calls).toBe(3)
        unsubscribe()
        local.reportIssue(null)
        expect(calls).toBe(3)
    })

    it('keeps the snapshot object stable between changes (useSyncExternalStore)', () => {
        const local = new PoseFrameBus()
        const before = local.getSnapshot()
        expect(local.getSnapshot()).toBe(before)
        local.reportIssue('permissionDenied')
        expect(local.getSnapshot()).not.toBe(before)
        expect(local.getSnapshot()).toEqual({
            running: false,
            session: 0,
            issue: 'permissionDenied',
        })
    })

    it('lets a subscriber exception surface (it is a bug, not bad input)', () => {
        const local = new PoseFrameBus()
        local.attach({}, () => {
            throw new Error('boom')
        })
        expect(() =>
            local.publish(at(1_000), local.getSnapshot().session)
        ).toThrow('boom')
    })
})

describe('PoseFrameBus — issues from several reporters', () => {
    it('clears an issue only for the reporter that raised it', () => {
        const bus = new PoseFrameBus()
        bus.reportIssue('modelMissing')
        bus.clearIssue('permissionDenied')
        expect(bus.getSnapshot().issue).toBe('modelMissing')
        bus.clearIssue('modelMissing')
        expect(bus.getSnapshot().issue).toBeNull()
    })
})
