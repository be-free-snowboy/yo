import { describe, expect, it } from 'vitest'
import { Landmark as L } from '@yo/domain'
import {
    HysteresisRepCounter,
    RepCountingSession,
    RepGate,
    RestBaseline,
    countingSpec,
} from '../index'
import { frame } from './helpers'
import { SeededRandom } from '../testing/random'

describe('HysteresisRepCounter', () => {
    it('counts a rep on return to rest (rest low) and ignores jitter in the dead band', () => {
        const c = new HysteresisRepCounter({ low: 0.3, high: 0.7 }, 'low')
        const values = [
            0, 0.1, 0.5, 0.75, 0.65, 0.72, 0.5, 0.35, 0.29, 0.31, 0.29,
        ]
        const reps = values.map((v, i) => c.update(v, i * 100)).filter(Boolean)
        expect(reps).toHaveLength(1)
        expect(reps[0]).toMatchObject({
            startedAt: 100,
            endedAt: 800,
            durationMs: 700,
            extreme: 0.75,
            restValue: 0,
        })
        expect(c.currentPhase).toBe('rest')
    })

    it('mirrors for rest high (squat knee angle)', () => {
        const c = new HysteresisRepCounter({ low: 110, high: 150 }, 'high')
        const reps = [170, 140, 100, 90, 120, 155, 170]
            .map((v, i) => c.update(v, i * 200))
            .filter(Boolean)
        expect(reps).toHaveLength(1)
        expect(reps[0]).toMatchObject({ extreme: 90, restValue: 170 })
        expect(c.isAtRest(160) && c.isActive(100)).toBe(true)
    })

    it('does not count an excursion already in progress at start, and resets', () => {
        const c = new HysteresisRepCounter({ low: 0.3, high: 0.7 }, 'low')
        expect(c.currentPhase).toBe('unknown')
        expect(
            [0.8, 0.9, 0.2].map((v, i) => c.update(v, i)).filter(Boolean)
        ).toHaveLength(0)
        expect(
            [0.8, 0.2].map((v, i) => c.update(v, 10 + i)).filter(Boolean)
        ).toHaveLength(1)
        c.reset()
        expect(c.currentPhase).toBe('unknown')
    })
})

describe('RepGate', () => {
    const gate = new RepGate({ min: 1000, max: 4000 })
    const cand = (durationMs: number) => ({
        startedAt: 0,
        endedAt: durationMs,
        durationMs,
        extreme: 1,
        restValue: 0,
    })
    it('accepts plausible reps and rejects too fast, too slow and occluded ones', () => {
        expect(gate.evaluate(cand(1500), 0)).toBeNull()
        expect(gate.evaluate(cand(600), 0)).toBe('tooFast')
        expect(gate.evaluate(cand(7000), 0)).toBe('tooSlow')
        expect(gate.evaluate(cand(1500), 800)).toBe('outOfFrame')
        expect(gate.evaluate(cand(700), 0)).toBeNull()
    })
})

describe('RestBaseline', () => {
    it('auto mode calibrates from the first still window, not the first frames', () => {
        const b = new RestBaseline('low', 0.2, { calibrationSamples: 3 })
        expect(b.isCalibrated).toBe(false)
        b.track(9)
        expect(b.observe(1, 0)).toBeNull()
        expect(b.observe(3, 1)).toBeNull()
        expect(b.observe(2, 2)).toBeNull() // spread 2 > band: still moving
        expect(b.observe(2.01, 3)).toBeNull()
        expect(b.observe(2.02, 4)).toBe('calibrated')
        expect(b.current).toBe(2.01)
        b.track(4.01)
        expect(b.current).toBeCloseTo(2.05)
        b.calibrate(Number.NaN)
        expect(b.current).toBeCloseTo(2.05)
        b.reset()
        expect(b.current).toBeUndefined()
        expect(() => new RestBaseline('low', 0)).toThrow(RangeError)
    })

    it('external mode waits for calibrate()', () => {
        const b = new RestBaseline('low', 0.2, { mode: 'external' })
        for (let t = 0; t < 20; t++) expect(b.observe(1, t)).toBeNull()
        b.calibrate(1)
        expect(b.current).toBe(1)
    })

    it('self-heals to the rest-side quantile when the baseline is clearly wrong', () => {
        const low = new RestBaseline('low', 0.1, {
            mode: 'external',
            healMinSpanMs: 1000,
            healWindowMs: 2000,
        })
        low.calibrate(0.5) // e.g. calibrated while standing on the box
        let healed: string | null = null
        for (let t = 0; t <= 1500 && !healed; t += 50)
            healed = low.observe(t % 500 < 250 ? 0 : 0.4, t)
        expect(healed).toBe('healed')
        expect(low.current).toBeCloseTo(0)
        const high = new RestBaseline('high', 0.1, {
            mode: 'external',
            healMinSpanMs: 1000,
        })
        high.calibrate(-0.5)
        for (let t = 0; t <= 1500; t += 50)
            high.observe(t % 500 < 250 ? 0 : -0.4, t)
        expect(high.current).toBeCloseTo(0)
        // A correct baseline is left alone.
        const ok = new RestBaseline('low', 0.1, {
            mode: 'external',
            healMinSpanMs: 1000,
        })
        ok.calibrate(0)
        for (let t = 0; t <= 3000; t += 50)
            expect(ok.observe(t % 500 < 250 ? 0 : 0.4, t)).toBeNull()
    })
})

describe('RepCountingSession', () => {
    const knee = countingSpec(
        {
            kind: 'angle',
            joints: [L.LEFT_HIP, L.LEFT_KNEE, L.LEFT_ANKLE],
            side: 'L',
        },
        { low: 110, high: 150 },
        'high',
        { min: 500, max: 5000 }
    )
    // Knee angle 90° when the ankle swings forward to (0.7, 0.7).
    const bent = (t: number) => frame(t, { [L.LEFT_ANKLE]: { x: 0.7, y: 0.7 } })
    const straight = (t: number) => frame(t)

    it('counts reps and reports range, adjustments and snapshot', () => {
        const s = new RepCountingSession(knee, {
            filter: { minCutoff: 50, beta: 0 },
        })
        let t = 0
        const reps: number[] = []
        for (let r = 0; r < 3; r++) {
            for (let i = 0; i < 10; i++) s.ingest(straight((t += 50)))
            for (let i = 0; i < 10; i++) s.ingest(bent((t += 50)))
            for (let i = 0; i < 10; i++) {
                for (const e of s.ingest(straight((t += 50))).events)
                    if (e.type === 'rep') reps.push(e.count)
            }
        }
        expect(reps).toEqual([1, 2, 3])
        expect(s.adjust(1)?.count).toBe(4)
        expect(s.adjust(-1, 999)).toEqual({
            type: 'adjusted',
            count: 3,
            delta: -1,
            at: 999,
        })
        const snap = s.snapshot()
        expect(snap).toMatchObject({
            count: 3,
            cameraReps: 3,
            corrections: 2,
            status: 'tracking',
        })
        expect(snap.meanRange).toBeGreaterThan(80)
        expect(s.phase).toBe('rest')
        expect(s.isRestValue(170)).toBe(true)
        expect(s.usesBaseline).toBe(false)
        expect(s.isCalibrated).toBe(true)
    })

    it('never adjusts below zero', () => {
        const s = new RepCountingSession(knee)
        expect(s.adjust(-1)).toBeNull()
    })

    it('reports out-of-frame and rejects reps with long gaps', () => {
        const s = new RepCountingSession(knee, {
            filter: { minCutoff: 50, beta: 0 },
        })
        let t = 0
        for (let i = 0; i < 5; i++) s.ingest(straight((t += 50)))
        s.ingest(bent((t += 50)))
        const statuses: string[] = []
        for (let i = 0; i < 15; i++) {
            for (const e of s.ingest(
                frame((t += 50), { [L.LEFT_HIP]: { visibility: 0 } })
            ).events)
                if (e.type === 'status') statuses.push(e.status)
        }
        expect(statuses).toEqual(['outOfFrame'])
        const events = [
            ...s.ingest(straight((t += 50))).events,
            ...s.ingest(straight((t += 50))).events,
        ]
        expect(events.map((e) => e.type)).toEqual(['status', 'rejected'])
        expect(s.snapshot().rejected.outOfFrame).toBe(1)
    })

    it('calibrates height signals before counting', () => {
        const hips = countingSpec(
            { kind: 'height', joints: [L.LEFT_HIP], side: 'avg' },
            { low: 0.1, high: 0.3 },
            'low',
            { min: 300, max: 5000 }
        )
        const s = new RepCountingSession(hips)
        expect(s.usesBaseline).toBe(true)
        expect(s.ingest(frame(0)).status).toBe('calibrating')
        s.calibrateBaseline(2.5)
        expect(s.isCalibrated).toBe(true)
        expect(s.ingest(frame(50)).value).toBeCloseTo(0)
    })
})

describe('RestBaseline — trial #3, m8 residue', () => {
    it('a noisy rest heals to the true rest level, not ~1.3 σ below it', () => {
        const rng = new SeededRandom(11)
        const sigma = 0.05
        for (const [side, truth] of [
            ['low', 0],
            ['high', 0],
        ] as const) {
            const b = new RestBaseline(side, 0.05, {
                mode: 'external',
                healMinSpanMs: 3000,
                healWindowMs: 4000,
            })
            b.calibrate(side === 'low' ? 0.5 : -0.5) // clearly wrong
            for (let t = 0; t <= 4000; t += 33)
                b.observe(truth + rng.gaussian(sigma), t)
            expect(Math.abs((b.current as number) - truth)).toBeLessThan(
                0.4 * sigma
            )
        }
    })
})
