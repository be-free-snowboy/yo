import { describe, expect, it } from 'vitest'
import { CameraSupervisor, SUPERVISOR_DEFAULTS } from '../camera-supervisor'

/** Drives the supervisor on a clock of its own; `run` ticks every 250 ms. */
function camera() {
    const s = new CameraSupervisor()
    let now = 1000
    const run = (ms: number, each: () => void = () => {}) => {
        for (const end = now + ms; now < end;) {
            now += 250
            each()
            s.tick(now)
        }
    }
    return {
        s,
        run,
        now: () => now,
        open() {
            s.setWanted(true, now)
            s.setAnalysing(true, now)
        },
        start() {
            this.open()
            s.onStarted(now)
            s.onFrame(now)
        },
        streaming: (ms: number) => run(ms, () => s.onFrame(now)),
    }
}

describe('CameraSupervisor', () => {
    it('is streaming once the first inference arrives, not when the session starts', () => {
        const c = camera()
        c.open()
        expect(c.s.getPlan()).toMatchObject({
            active: true,
            status: 'starting',
        })
        c.s.onStarted(c.now())
        expect(c.s.getPlan().status).toBe('starting')
        c.s.onFrame(c.now())
        expect(c.s.getPlan().status).toBe('streaming')
    })

    it('a runtime error rebuilds the session instead of ending camera counting', () => {
        const c = camera()
        c.start()
        const { generation } = c.s.getPlan()
        c.s.onError(c.now())
        expect(c.s.getPlan()).toMatchObject({
            active: false,
            generation: generation + 1,
            status: 'recovering',
        })
        c.run(500)
        expect(c.s.getPlan().active).toBe(true)
        c.s.onStarted(c.now())
        c.s.onFrame(c.now())
        expect(c.s.getPlan().status).toBe('streaming')
    })

    it('notices a frozen stream that reports no error', () => {
        const c = camera()
        c.start()
        c.streaming(5000)
        c.run(SUPERVISOR_DEFAULTS.stallMs - 250)
        expect(c.s.getPlan().status).toBe('streaming')
        c.run(500)
        expect(c.s.getPlan().status).toBe('recovering')
    })

    it('a camera that never starts is retried with growing waits, then fails; retry revives it', () => {
        const c = camera()
        c.open()
        c.run(60_000)
        expect(c.s.getPlan()).toMatchObject({
            active: false,
            status: 'failed',
            generation: SUPERVISOR_DEFAULTS.backoffMs.length + 1,
        })
        c.s.retry(c.now())
        expect(c.s.getPlan()).toMatchObject({
            active: true,
            status: 'starting',
        })
    })

    it('trouble after a healthy while starts counting from zero', () => {
        const c = camera()
        c.start()
        for (let i = 0; i < 10; i++) {
            c.s.onError(c.now())
            c.run(5000)
            c.s.onStarted(c.now())
            c.streaming(SUPERVISOR_DEFAULTS.healthyMs + 250)
            expect(c.s.getPlan()).toMatchObject({
                status: 'streaming',
                attempts: 0,
            })
        }
    })

    it('the background is neither a failure nor a stall', () => {
        const c = camera()
        c.start()
        c.s.setForeground(false, c.now())
        expect(c.s.getPlan()).toMatchObject({
            active: false,
            status: 'suspended',
        })
        c.run(60_000)
        c.s.setForeground(true, c.now())
        expect(c.s.getPlan()).toMatchObject({ active: true, attempts: 0 })
    })

    it('a phone call keeps the session and resumes it', () => {
        const c = camera()
        c.start()
        const { generation } = c.s.getPlan()
        c.s.onInterrupted(c.now())
        c.run(30_000)
        expect(c.s.getPlan()).toMatchObject({
            active: true,
            generation,
            status: 'suspended',
        })
        c.s.onInterruptionEnded(c.now())
        c.s.onFrame(c.now())
        expect(c.s.getPlan().status).toBe('streaming')
    })

    it('stays open through a rest without expecting frames', () => {
        const c = camera()
        c.start()
        c.s.setAnalysing(false, c.now())
        c.run(60_000)
        expect(c.s.getPlan()).toMatchObject({
            active: true,
            status: 'streaming',
            attempts: 0,
        })
    })
})
