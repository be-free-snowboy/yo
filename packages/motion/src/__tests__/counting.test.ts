import { describe, expect, it } from 'vitest'
import { Landmark as L } from '@yo/domain'
import {
    HysteresisRepCounter,
    RepCountingSession,
    RepGate,
    RestBaseline,
    countingSpec,
    type RepEvent,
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

describe('HysteresisRepCounter — hold at the far side (trial #5, M8)', () => {
    it('measures the time spent beyond the far threshold between samples that are both beyond it', () => {
        const c = new HysteresisRepCounter({ low: 0.3, high: 0.7 }, 'low')
        const at = (values: number[]) =>
            values.map((v, i) => c.update(v, i * 100)).find(Boolean)
        // 0.75 → 0.8 → 0.9 is 200 ms beyond 0.7; the lone 0.71 after a dip adds nothing.
        expect(at([0, 0.75, 0.8, 0.9, 0.5, 0.71, 0.2])).toMatchObject({
            farMs: 200,
        })
        // A spike that crosses the far threshold on one sample holds 0 ms.
        const spike = new HysteresisRepCounter({ low: 0.3, high: 0.7 }, 'low')
        expect(
            [0, 0.8, 0.2].map((v, i) => spike.update(v, i * 100)).find(Boolean)
        ).toMatchObject({ farMs: 0 })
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
        farMs: durationMs / 2,
    })
    it('accepts plausible reps and rejects too fast, too slow and occluded ones', () => {
        expect(gate.evaluate(cand(1500), 0)).toBeNull()
        expect(gate.evaluate(cand(600), 0)).toBe('tooFast')
        expect(gate.evaluate(cand(7000), 0)).toBe('tooSlow')
        expect(gate.evaluate(cand(1500), 800)).toBe('outOfFrame')
        expect(gate.evaluate(cand(700), 0)).toBeNull()
    })

    it('rejects a rep that touched the far side without holding it (trial #5, M8)', () => {
        // The hold must last 0.3 × repMs.min = 300 ms.
        expect(gate.evaluate({ ...cand(1500), farMs: 300 }, 0)).toBeNull()
        expect(gate.evaluate({ ...cand(1500), farMs: 120 }, 0)).toBe('brief')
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

    describe('the opening pair (trial #5, M8)', () => {
        const session = (confirmFirstRep = true) =>
            new RepCountingSession(knee, {
                filter: { minCutoff: 50, beta: 0 },
                confirmFirstRep,
            })
        /** Rest, a bend held `bentFrames` × 50 ms, rest; returns the events. */
        const rep = (s: RepCountingSession, t0: number, bentFrames = 20) => {
            const events: RepEvent[] = []
            let t = t0
            for (let i = 0; i < 10; i++)
                events.push(...s.ingest(straight((t += 50))).events)
            for (let i = 0; i < bentFrames; i++)
                events.push(...s.ingest(bent((t += 50))).events)
            for (let i = 0; i < 10; i++)
                events.push(...s.ingest(straight((t += 50))).events)
            return { events, end: t }
        }
        const reps = (events: readonly RepEvent[]) =>
            events.filter(
                (e): e is Extract<RepEvent, { type: 'rep' }> => e.type === 'rep'
            )

        it('holds the first rep and counts it with the second, in the same frame', () => {
            const s = session()
            const first = rep(s, 0)
            expect(reps(first.events)).toEqual([])
            expect(s.hasPendingRep).toBe(true)
            expect(s.snapshot().count).toBe(0)
            const second = rep(s, first.end)
            const counted = reps(second.events)
            expect(counted.map((e) => e.count)).toEqual([1, 2])
            // The first keeps its own time: it ended a whole rep earlier.
            expect(counted[0]!.at).toBeLessThan(counted[1]!.at - 1000)
            expect(s.hasPendingRep).toBe(false)
            expect(reps(rep(s, second.end).events)).toHaveLength(1)
            expect(s.snapshot()).toMatchObject({ count: 3, cameraReps: 3 })
        })

        it('drops a lone rep that no second rep follows within repMs.max', () => {
            const s = session()
            let { end } = rep(s, 0)
            const later = []
            for (let i = 0; i < 120; i++)
                later.push(...s.ingest(straight((end += 50))).events)
            expect(later).toContainEqual(
                expect.objectContaining({
                    type: 'rejected',
                    reason: 'unconfirmed',
                })
            )
            expect(s.hasPendingRep).toBe(false)
            expect(s.snapshot().rejected.unconfirmed).toBe(1)
            // The next rep starts a new pair; nothing was counted.
            expect(reps(rep(s, end).events)).toEqual([])
            expect(s.snapshot().count).toBe(0)
        })

        it('a rep of another shape does not confirm the waiting one, and must pass the first-rep checks to replace it', () => {
            const s = session()
            let { end } = rep(s, 0, 30)
            // 8 × 50 ms bent: a third of the first rep's duration, under repMs.min.
            const short = rep(s, end, 8)
            expect(reps(short.events)).toEqual([])
            expect(
                short.events.filter((e) => e.type === 'rejected')
            ).toMatchObject([{ reason: 'unconfirmed' }, { reason: 'tooFast' }])
            expect(s.hasPendingRep).toBe(false)
            end = rep(s, short.end, 30).end
            expect(reps(rep(s, end, 30).events).map((e) => e.count)).toEqual([
                1, 2,
            ])
        })

        it('confirmFirstRep: false counts the first rep at once', () => {
            const s = session(false)
            expect(reps(rep(s, 0).events)).toHaveLength(1)
        })

        it('a new rest level forgets the waiting rep', () => {
            const s = new RepCountingSession(
                countingSpec(
                    { kind: 'height', joints: [L.LEFT_HIP], side: 'avg' },
                    { low: 0.1, high: 0.3 },
                    'low',
                    { min: 300, max: 5000 }
                ),
                { baseline: { mode: 'external' } }
            )
            s.calibrateBaseline(2.5)
            let t = 0
            // The whole body rises (rigid torso), as on a step.
            const hip = (y: number) =>
                frame((t += 50), {
                    [L.LEFT_HIP]: { y },
                    [L.RIGHT_HIP]: { y },
                    [L.LEFT_SHOULDER]: { y: y - 0.2 },
                    [L.RIGHT_SHOULDER]: { y: y - 0.2 },
                })
            for (let i = 0; i < 10; i++) s.ingest(hip(0.5))
            for (let i = 0; i < 20; i++) s.ingest(hip(0.4))
            for (let i = 0; i < 10; i++) s.ingest(hip(0.5))
            expect(s.hasPendingRep).toBe(true)
            s.calibrateBaseline(2.4)
            expect(s.hasPendingRep).toBe(false)
            s.ingest(hip(0.5))
            s.discardPending()
            expect(s.snapshot().count).toBe(0)
        })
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
