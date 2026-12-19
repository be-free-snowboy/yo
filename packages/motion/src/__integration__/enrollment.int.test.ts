import { describe, expect, it } from 'vitest'
import { LANDMARK_COUNT, MotionTemplate, asId } from '@yo/domain'
import {
    EnrollmentTrial,
    MotionEnrollment,
    RepCountingSession,
    TrialAdvisor,
} from '../index'
import { CalfRaise, Squat, StepUp, SyntheticPoseStream } from '../testing'

const enrollment = new MotionEnrollment()

describe('motion enrollment: reference clip → template draft', () => {
    it('step-up: finds a periodic signal, thresholds, rest side and rep durations', () => {
        const clip = new SyntheticPoseStream(new StepUp(), { seed: 31 })
            .still(1200)
            .reps(8, 2200)
            .still(1200)
            .frames()
        const proposal = enrollment.analyze(clip, 'side').unwrap()
        const { best } = proposal
        expect(proposal.detectedReps).toBe(8)
        expect(best.thresholds.low).toBeLessThan(best.thresholds.high)
        expect(best.repMs.min).toBeLessThan(2200 * 0.8)
        expect(best.repMs.max).toBeGreaterThan(2200 * 1.2)
        expect(best.view).toBe('side')
        expect(best.fps).toBeLessThanOrEqual(15)
        expect(best.frames.length % (LANDMARK_COUNT * 3)).toBe(0)
        expect(best.frames.length).toBeGreaterThan(0)
        expect(proposal.ranked.length).toBeGreaterThanOrEqual(1)
        // The draft is a valid domain template.
        const template = MotionTemplate.create({
            id: asId('tpl-1'),
            exerciseId: asId('ex-1'),
            version: 1,
            ...best,
        })
        expect(template.ok).toBe(true)
    })

    it('squat: the enrolled template counts a fresh 100-rep session within 5 %', () => {
        const clip = new SyntheticPoseStream(new Squat(), { seed: 32 })
            .still(1200)
            .reps(8, 2000)
            .still(1200)
            .frames()
        const { best } = enrollment.analyze(clip, 'side').unwrap()
        expect(best.restSide).toBe(
            best.signal.kind === 'angle' ? 'high' : best.restSide
        )
        const session = new RepCountingSession(best)
        for (const f of new SyntheticPoseStream(new Squat(), { seed: 33 })
            .still(1500)
            .reps(100, 2000, { tempoJitter: 0.25 })
            .still(1500)
            .frames())
            session.ingest(f)
        expect(Math.abs(session.snapshot().count - 100)).toBeLessThanOrEqual(5)
    })

    it('calf raise: a small movement is still found', () => {
        const clip = new SyntheticPoseStream(new CalfRaise(), {
            seed: 34,
            noise: 0.002,
        })
            .still(1200)
            .reps(10, 1600)
            .still(1200)
            .frames()
        const proposal = enrollment.analyze(clip, 'side').unwrap()
        expect(proposal.detectedReps).toBeGreaterThanOrEqual(9)
    })

    it('rejects clips without a body, too short, or without repetition', () => {
        expect(enrollment.analyze([], 'side').ok).toBe(false)
        const short = new SyntheticPoseStream(new Squat(), { seed: 1 })
            .still(600)
            .frames()
        const r1 = enrollment.analyze(short, 'side')
        expect(!r1.ok && r1.error.code).toBe('enrollment.too_short')
        const still = new SyntheticPoseStream(new Squat(), { seed: 1 })
            .still(8000)
            .frames()
        const r2 = enrollment.analyze(still, 'side')
        expect(!r2.ok && r2.error.code).toBe('enrollment.no_repetition')
        const absent = new SyntheticPoseStream(new Squat(), { seed: 1 })
            .absent(4000)
            .frames()
        const r3 = enrollment.analyze(absent, 'side')
        expect(!r3.ok && r3.error.code).toBe('enrollment.no_body')
    })

    it('needs at least three detected repetitions', () => {
        const clip = new SyntheticPoseStream(new Squat(), { seed: 35 })
            .still(1200)
            .reps(2, 2000)
            .still(1200)
            .frames()
        expect(enrollment.analyze(clip, 'side').ok).toBe(false)
    })
})

describe('5-rep trial and advisor', () => {
    const clip = new SyntheticPoseStream(new Squat(), { seed: 41 })
        .still(1200)
        .reps(8, 2000)
        .still(1200)
        .frames()
    const proposal = enrollment.analyze(clip, 'side').unwrap()
    const trialFrames = new SyntheticPoseStream(new Squat(), { seed: 42 })
        .still(1500)
        .reps(5, 2000)
        .still(1500)
        .frames()

    it('accepts when the trial counts exactly five', () => {
        const trial = new EnrollmentTrial().evaluate(proposal.best, trialFrames)
        expect(trial).toMatchObject({ expected: 5, counted: 5, matches: true })
        expect(
            new TrialAdvisor().advise(
                proposal,
                proposal.best,
                trial,
                trialFrames
            )
        ).toEqual({ kind: 'accept' })
    })

    it('suggests the next signal that counts correctly, then the other view, then re-recording', () => {
        const advisor = new TrialAdvisor()
        const broken = {
            ...proposal.best,
            thresholds: { low: 1000, high: 2000 },
        }
        const failed = new EnrollmentTrial().evaluate(broken, trialFrames)
        expect(failed.matches).toBe(false)
        const advice = advisor.advise(proposal, broken, failed, trialFrames)
        expect(['tryNextSignal', 'changeView']).toContain(advice.kind)

        const onlyOne = { ...proposal, ranked: proposal.ranked.slice(0, 1) }
        expect(
            advisor.advise(
                onlyOne,
                onlyOne.ranked[0]!.draft!,
                failed,
                trialFrames
            )
        ).toEqual({ kind: 'changeView', view: 'front' })
        expect(
            advisor.advise(
                onlyOne,
                onlyOne.ranked[0]!.draft!,
                failed,
                trialFrames,
                ['side', 'front']
            )
        ).toEqual({ kind: 'reRecord' })
        const front = { ...onlyOne.ranked[0]!.draft!, view: 'front' as const }
        expect(
            advisor.advise(onlyOne, front, failed, trialFrames, ['front'])
        ).toEqual({ kind: 'changeView', view: 'side' })
    })
})
