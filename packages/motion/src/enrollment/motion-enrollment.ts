import {
    LANDMARK_COUNT,
    Result,
    DomainError,
    SignalSpecs,
    type CameraView,
    type RepDurationRange,
    type RepThresholds,
    type RestSide,
    type SignalSpec,
} from '@yo/domain'
import { BodyNormalizer, type NormalizedPose } from '../pose/body-normalizer'
import type { PoseFrame } from '../pose/pose-frame'
import { SignalExtractorFactory } from '../signals/signal-extractor'
import { OneEuroFilter } from '../signals/one-euro-filter'
import { HysteresisRepCounter } from '../counting/hysteresis-counter'
import { DEFAULT_CANDIDATES } from './candidates'
import { median, periodicity, quantile, resample } from './series'
import { estimateNoise } from '../signals/noise'

export class EnrollmentError extends DomainError {}

/** Everything needed to create a `MotionTemplate` from a reference clip. */
export interface TemplateDraft {
    readonly view: CameraView
    readonly fps: number
    readonly frames: Float32Array
    readonly signal: SignalSpec
    readonly thresholds: RepThresholds
    readonly restSide: RestSide
    readonly repMs: RepDurationRange
    readonly refRange: number
}

export interface CandidateScore {
    readonly signal: SignalSpec
    /** periodicity × normalized amplitude; higher is better. */
    readonly score: number
    readonly periodicity: number
    readonly amplitude: number
    readonly coverage: number
    readonly draft?: TemplateDraft
    readonly detectedReps: number
}

export interface EnrollmentProposal {
    readonly best: TemplateDraft
    readonly detectedReps: number
    /** All usable candidates, best first — the trial advisor falls back along this list. */
    readonly ranked: readonly CandidateScore[]
}

export interface EnrollmentOptions {
    readonly candidates: readonly SignalSpec[]
    /** Thresholds at these fractions of the robust range (spec: 30 % / 70 %). */
    readonly lowFraction: number
    readonly highFraction: number
    readonly minCoverage: number
    readonly minPeriodicity: number
    readonly minAmplitude: number
    /** The range must also exceed this many times the measured sensor noise σ. */
    readonly minSignalToNoise: number
    readonly minReps: number
    /** Plausible rep period band, ms. */
    readonly minPeriodMs: number
    readonly maxPeriodMs: number
    /** Template frames are stored at most at this rate and for at most this long. */
    readonly storeHz: number
    readonly storeMaxMs: number
    /**
     * Narrow the measured range by the noise seen at rest before placing thresholds.
     * On for the starter calibration of one known signal (trial #2, m8); off for open
     * enrollment, where a narrower band would let a noisy, wrong signal through.
     */
    readonly noiseCorrection: boolean
}

export const ENROLLMENT_DEFAULTS: EnrollmentOptions = {
    candidates: DEFAULT_CANDIDATES,
    lowFraction: 0.3,
    highFraction: 0.7,
    minCoverage: 0.8,
    minPeriodicity: 0.35,
    minAmplitude: 0.12,
    minSignalToNoise: 5,
    minReps: 3,
    minPeriodMs: 500,
    maxPeriodMs: 8000,
    storeHz: 15,
    storeMaxMs: 20_000,
    noiseCorrection: false,
}

const ANALYSIS_HZ = 20

/**
 * Motion enrollment (spec "동작 등록"): reference clip → skeleton → normalization →
 * the clearest periodic signal → thresholds at 30 %/70 % → template draft. The raw
 * clip is never kept; only normalized frames go into the draft.
 */
export class MotionEnrollment {
    private readonly options: EnrollmentOptions
    private readonly factory = new SignalExtractorFactory()

    constructor(options: Partial<EnrollmentOptions> = {}) {
        this.options = { ...ENROLLMENT_DEFAULTS, ...options }
    }

    analyze(
        frames: readonly PoseFrame[],
        view: CameraView
    ): Result<EnrollmentProposal, EnrollmentError> {
        const normalizer = new BodyNormalizer()
        const poses = frames
            .toSorted((a, b) => a.timestampMs - b.timestampMs)
            .map((f) => normalizer.normalize(f))
            .filter((p): p is NormalizedPose => p !== null)
        if (poses.length < 10) {
            return Result.err(
                new EnrollmentError(
                    'enrollment.no_body',
                    'The body was not visible in the clip'
                )
            )
        }
        const durationMs =
            (poses.at(-1) as NormalizedPose).timestampMs -
            (poses[0] as NormalizedPose).timestampMs
        if (durationMs < this.options.minPeriodMs * this.options.minReps) {
            return Result.err(
                new EnrollmentError(
                    'enrollment.too_short',
                    'The clip is too short'
                )
            )
        }
        const fps = ((poses.length - 1) * 1000) / durationMs

        const scored = this.options.candidates
            .map((signal) =>
                this.score(signal, poses, frames.length, view, fps)
            )
            .filter((c): c is CandidateScore => c !== null)
            .toSorted((a, b) => b.score - a.score)
        const usable = scored.filter((c) => c.draft !== undefined)
        const best = usable[0]
        if (!best?.draft) {
            return Result.err(
                new EnrollmentError(
                    'enrollment.no_repetition',
                    'No clearly repeating movement was found',
                    {
                        candidates: scored.map((c) => ({
                            signal: SignalSpecs.key(c.signal),
                            score: c.score,
                        })),
                    }
                )
            )
        }
        return Result.ok({
            best: best.draft,
            detectedReps: best.detectedReps,
            ranked: usable,
        })
    }

    private score(
        signal: SignalSpec,
        poses: readonly NormalizedPose[],
        frameCount: number,
        view: CameraView,
        fps: number
    ): CandidateScore | null {
        const extractor = this.factory.create(signal)
        const samples: { t: number; v: number }[] = []
        for (const pose of poses) {
            const v = extractor.extract(pose)
            if (v !== null) samples.push({ t: pose.timestampMs, v })
        }
        const coverage = samples.length / Math.max(frameCount, 1)
        if (samples.length < 10 || coverage < this.options.minCoverage)
            return null

        const filter = new OneEuroFilter()
        const scale = extractor.naturalScale
        const smoothed = samples.map((s) => ({
            t: s.t,
            v: filter.filter(s.v / scale, s.t) * scale,
        }))
        const sorted = smoothed.map((s) => s.v).toSorted((a, b) => a - b)
        const loRaw = quantile(sorted, 0.05)
        const hiRaw = quantile(sorted, 0.95)
        const rawRange = hiRaw - loRaw
        const amplitude = rawRange / scale

        const uniform = resample(smoothed, ANALYSIS_HZ, 400)
        const per = uniform
            ? periodicity(
                  uniform,
                  Math.round((this.options.minPeriodMs * ANALYSIS_HZ) / 1000),
                  Math.round((this.options.maxPeriodMs * ANALYSIS_HZ) / 1000)
              )
            : { strength: 0, lag: 0 }
        const noise = estimateNoise(samples.map((s) => s.v))
        const score = per.strength * Math.min(amplitude, 1.5)
        const base = {
            signal,
            score,
            periodicity: per.strength,
            amplitude,
            coverage,
            detectedReps: 0,
        }
        if (
            per.strength < this.options.minPeriodicity ||
            amplitude < this.options.minAmplitude ||
            rawRange < this.options.minSignalToNoise * noise
        )
            return base

        // Rest side: where the clip starts and ends (the user begins and finishes at rest).
        const edge = Math.max(3, Math.floor(smoothed.length * 0.08))
        const edgeValues = [
            ...smoothed.slice(0, edge),
            ...smoothed.slice(-edge),
        ].map((s) => s.v)
        const restSide: RestSide =
            median(edgeValues) - loRaw <= hiRaw - median(edgeValues)
                ? 'low'
                : 'high'

        // The 5–95 % range of a noisy clip is wider than the movement itself, which
        // pushes the far threshold beyond weak reps (trial #2, m8). σ of the smoothed
        // noise is measured on the still edges of the clip, where the user stands at
        // rest, and each end of the range is pulled in by one σ (tuned on the
        // box × torso × noise matrix in robustness.int.test.ts; more over-counts).
        const restLevel = median(edgeValues)
        const sigma =
            1.4826 * median(edgeValues.map((v) => Math.abs(v - restLevel)))
        const shrink = this.options.noiseCorrection
            ? Math.min(sigma, rawRange * 0.2)
            : 0
        const lo = loRaw + shrink
        const hi = hiRaw - shrink
        const range = hi - lo

        // Height signals are stored relative to the rest level (ADR: rest baseline).
        const offset = SignalExtractorFactory.needsBaseline(signal)
            ? restSide === 'low'
                ? lo
                : hi
            : 0
        const thresholds = {
            low: lo + range * this.options.lowFraction - offset,
            high: lo + range * this.options.highFraction - offset,
        }
        const durations = this.repDurations(
            smoothed,
            thresholds,
            restSide,
            offset
        )
        if (durations.length < this.options.minReps)
            return { ...base, detectedReps: durations.length }

        // Generous bounds: the gate only exists to reject noise spikes and stuck holds;
        // rehab users legitimately move much slower than their reference clip.
        const repMs = {
            min: Math.max(250, Math.round(Math.min(...durations) * 0.5)),
            max: Math.min(60_000, Math.round(Math.max(...durations) * 3)),
        }
        const draft: TemplateDraft = {
            view,
            fps: Math.min(fps, this.options.storeHz),
            frames: this.storeFrames(poses),
            signal: SignalSpecs.parse(signal).unwrap(),
            thresholds,
            restSide,
            repMs,
            refRange: range,
        }
        return { ...base, draft, detectedReps: durations.length }
    }

    private repDurations(
        samples: readonly { t: number; v: number }[],
        thresholds: RepThresholds,
        restSide: RestSide,
        offset: number
    ): number[] {
        const counter = new HysteresisRepCounter(thresholds, restSide)
        const out: number[] = []
        for (const s of samples) {
            const rep = counter.update(s.v - offset, s.t)
            if (rep && rep.durationMs >= this.options.minPeriodMs * 0.5)
                out.push(rep.durationMs)
        }
        return out
    }

    private storeFrames(poses: readonly NormalizedPose[]): Float32Array {
        const interval = 1000 / this.options.storeHz
        const start = (poses[0] as NormalizedPose).timestampMs
        const kept: NormalizedPose[] = []
        let next = start
        for (const pose of poses) {
            if (pose.timestampMs - start > this.options.storeMaxMs) break
            if (pose.timestampMs >= next) {
                kept.push(pose)
                next = pose.timestampMs + interval
            }
        }
        const out = new Float32Array(kept.length * LANDMARK_COUNT * 3)
        kept.forEach((pose, i) => out.set(pose.points, i * LANDMARK_COUNT * 3))
        return out
    }
}
