import { describe, expect, it } from 'vitest'
import { InferenceRateMonitor, SetActivityDetector } from '../index'

describe('InferenceRateMonitor', () => {
    const feed = (
        m: InferenceRateMonitor,
        from: number,
        to: number,
        hz: number
    ) => {
        const out = []
        for (let t = from; t < to; t += 1000 / hz) {
            const tr = m.record(t)
            if (tr) out.push(tr)
        }
        return out
    }

    it('stays normal at healthy rates and measures the average', () => {
        const m = new InferenceRateMonitor()
        expect(feed(m, 0, 10_000, 20)).toEqual([])
        expect(m.currentLevel).toBe('normal')
        expect(m.hz(9_999)).toBeCloseTo(20, 0)
        expect(m.averageHz()).toBeCloseTo(20, 0)
    })

    it('degrades after 3 s below 10 Hz, falls back after 3 s more, and fallback sticks', () => {
        const m = new InferenceRateMonitor()
        feed(m, 0, 3000, 20)
        const transitions = feed(m, 3000, 15_000, 6)
        expect(transitions.map((t) => t.to)).toEqual(['degraded', 'fallback'])
        expect(transitions[0]!.at - 3000).toBeGreaterThanOrEqual(3000)
        feed(m, 15_000, 25_000, 25)
        expect(m.currentLevel).toBe('fallback')
        m.reset()
        expect(m.currentLevel).toBe('fallback')
    })

    it('recovers from degraded only after sustained recovery rate (hysteresis)', () => {
        const m = new InferenceRateMonitor()
        feed(m, 0, 3000, 20)
        feed(m, 3000, 8000, 6)
        expect(m.currentLevel).toBe('degraded')
        expect(feed(m, 8000, 10_000, 11)).toEqual([])
        const back = feed(m, 10_000, 16_000, 20)
        expect(back.map((t) => t.to)).toEqual(['normal'])
        m.reset()
        expect(m.currentLevel).toBe('normal')
        expect(m.averageHz()).toBeUndefined()
    })

    it('detects a stalled camera through evaluate()', () => {
        const m = new InferenceRateMonitor()
        feed(m, 0, 3000, 20)
        expect(m.evaluate(4000)).toBeNull()
        expect(m.evaluate(7000)?.to).toBe('degraded')
        expect(
            () => new InferenceRateMonitor({ targetHz: 10, recoveryHz: 5 })
        ).toThrow(RangeError)
    })
})

describe('SetActivityDetector', () => {
    const sample = (
        at: number,
        value: number | null,
        reps = 0,
        atRest = true
    ) => ({ at, value, raw: value, atRest, reps })

    it('starts after the ready pose and countdown, announces the target and keeps counting until the user rests', () => {
        const d = new SetActivityDetector(0.2, 3)
        const events = []
        for (let t = 0; t <= 1000; t += 100)
            events.push(...d.update(sample(t, 0.01)))
        expect(events.map((e) => e.type)).toEqual(['ready'])
        expect(d.current.kind).toBe('countdown')
        for (let t = 1100; t <= 4000; t += 100)
            events.push(...d.update(sample(t, 0.01)))
        expect(events.map((e) => e.type)).toEqual(['ready', 'started'])
        const ready = events[0] as { startsAt: number; at: number }
        expect(ready.startsAt - ready.at).toBe(3000)
        expect(events[1]).toEqual({ type: 'started', at: ready.startsAt })
        expect(d.update(sample(5000, 0.3, 2, false))).toEqual([])
        expect(d.update(sample(6000, 0.3, 3, false))).toEqual([
            { type: 'targetReached', at: 6000 },
        ])
        // One more rep past the target is counted (trial #3, N1) …
        expect(d.update(sample(7000, 0.3, 4, false))).toEqual([])
        expect(d.current.kind).toBe('active')
        // … and 2.5 s at rest after the target ends the set.
        expect(d.update(sample(8000, 0.01, 4))).toEqual([])
        expect(d.update(sample(10_600, 0.01, 4))).toEqual([
            { type: 'stopped', reason: 'idle', at: 10_600 },
        ])
        expect(d.stopNow(11_000)).toBeNull()
        const strict = new SetActivityDetector(0.2, 3, { stopAtTarget: true })
        strict.startNow(0)
        expect(strict.update(sample(1000, 0.01, 3))).toEqual([
            { type: 'stopped', reason: 'target', at: 1000 },
        ])
    })

    it('measures the rest level spread: MAD σ for the bulk, p99 for the tail (trial #5, M8)', () => {
        const d = new SetActivityDetector(0.2, 3)
        expect(d.levelSpread(0, 2000)).toEqual({ sigma: 0, tail: 0 })
        // 100 samples, ±0.01 alternating, three excursions to 0.08: the MAD does
        // not see them, the 99th percentile does.
        for (let i = 0; i < 100; i++) {
            const out = i === 30 || i === 50 || i === 70
            d.update(sample(i * 20, out ? 0.08 : i % 2 ? 0.01 : -0.01))
        }
        const spread = d.levelSpread(2000, 2000)
        expect(spread.sigma).toBeCloseTo(1.4826 * 0.02, 6)
        expect(spread.tail).toBeCloseTo(0.07)
        // Only the window asked for counts.
        expect(d.levelSpread(2000, 500).tail).toBeCloseTo(0.02)
    })

    it('cancels the countdown when the user leaves rest or the frame', () => {
        const d = new SetActivityDetector(0.2, undefined)
        for (let t = 0; t <= 1000; t += 100) d.update(sample(t, 0.01))
        // A single lost frame is tolerated (300 ms grace) …
        expect(d.update(sample(1100, null))).toEqual([])
        expect(d.update(sample(1200, 0.01))).toEqual([])
        // … a longer loss cancels.
        expect(d.update(sample(1300, null))).toEqual([])
        expect(d.update(sample(1700, null))).toEqual([
            { type: 'countdownCancelled', at: 1700 },
        ])
        expect(d.current.kind).toBe('waiting')
        // Moving (not still) never becomes ready.
        const moving = new SetActivityDetector(0.2, undefined)
        const events = []
        for (let t = 0; t <= 3000; t += 100)
            events.push(
                ...moving.update(sample(t, 0.075 + 0.075 * Math.sin(t / 150)))
            )
        expect(events).toEqual([])
    })

    it('stops when idle after at least one rep, but not before any rep', () => {
        const d = new SetActivityDetector(0.2, undefined, { idleStopMs: 3000 })
        d.startNow(0)
        for (let t = 0; t <= 5000; t += 250)
            expect(d.update(sample(t, 0))).toEqual([])
        d.update(sample(5250, 0.3, 1, false))
        const events = []
        for (let t = 5500; t <= 10_000; t += 250)
            events.push(...d.update(sample(t, 0, 1)))
        // Last progress (the rep) at 5250; back at rest since → idle 3 s later.
        expect(events).toEqual([{ type: 'stopped', reason: 'idle', at: 8250 }])
    })

    it('keeps going while the user is moving', () => {
        const d = new SetActivityDetector(0.2, undefined, { idleStopMs: 2000 })
        d.startNow(0)
        d.update(sample(100, 0.3, 1, false))
        const events = []
        for (let t = 200; t <= 6000; t += 100)
            events.push(
                ...d.update(sample(t, (t / 100) % 2 === 0 ? 0 : 0.2, 1, false))
            )
        expect(events).toEqual([])
        expect(d.stopNow(6100)).toEqual({
            type: 'stopped',
            reason: 'manual',
            at: 6100,
        })
        expect(() => new SetActivityDetector(0, 1)).toThrow(RangeError)
    })
})
