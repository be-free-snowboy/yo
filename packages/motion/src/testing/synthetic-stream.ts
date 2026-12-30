import { LANDMARK_COUNT, Landmark } from '@yo/domain'
import type { PoseFrame, PosePoint } from '../pose/pose-frame'
import { BodyModel, SideCamera, type KinematicPose } from './body-model'
import type { Movement } from './motions'
import { SeededRandom } from './random'

export interface StreamOptions {
    readonly seed: number
    readonly fps: number
    /** Gaussian landmark noise, image-height units. */
    readonly noise: number
    /** Timestamp jitter as a fraction of the frame interval. */
    readonly timestampJitter: number
    /** Probability that a frame is dropped entirely. */
    readonly dropRate: number
    /** Probability per frame that a random limb is briefly occluded. */
    readonly occlusionRate: number
    readonly camera: SideCamera
    readonly model: BodyModel
}

export const STREAM_DEFAULTS: StreamOptions = {
    seed: 1,
    fps: 24,
    noise: 0.003,
    timestampJitter: 0.15,
    dropRate: 0.02,
    occlusionRate: 0.01,
    camera: new SideCamera(),
    model: new BodyModel(),
}

type Segment =
    | { kind: 'hold'; ms: number; pose: 'rest' | 'top' }
    | {
          kind: 'reps'
          count: number
          tempoMs: number
          tempoJitter: number
          pauseMs: number
      }
    | { kind: 'partial'; ms: number; depth: number }
    | { kind: 'absent'; ms: number }
    | { kind: 'camera'; dy: number }

/**
 * Builds a realistic, reproducible BlazePose stream for a scripted session —
 * "stand still, do 20 reps at ~2 s each, walk out of frame…" — with noise, frame drops,
 * occlusion and tempo variation. `groundTruthReps` is what a perfect counter reports.
 */
export class SyntheticPoseStream {
    private readonly segments: Segment[] = []
    private cameraShifts: { at: number; dy: number }[] = []
    private readonly options: StreamOptions

    constructor(
        readonly movement: Movement,
        options: Partial<StreamOptions> = {}
    ) {
        this.options = { ...STREAM_DEFAULTS, ...options }
    }

    /** Standing still at the rest position. */
    still(ms: number): this {
        this.segments.push({ kind: 'hold', ms, pose: 'rest' })
        return this
    }

    /** Holding the far end of the movement (e.g. standing on the box). */
    holdTop(ms: number): this {
        this.segments.push({ kind: 'hold', ms, pose: 'top' })
        return this
    }

    reps(
        count: number,
        tempoMs = 2000,
        options: { tempoJitter?: number; pauseMs?: number } = {}
    ): this {
        this.segments.push({
            kind: 'reps',
            count,
            tempoMs,
            tempoJitter: options.tempoJitter ?? 0.2,
            pauseMs: options.pauseMs ?? 150,
        })
        return this
    }

    /** A movement that does not reach the far threshold (e.g. a half step). */
    partial(ms: number, depth = 0.3): this {
        this.segments.push({ kind: 'partial', ms, depth })
        return this
    }

    /** The phone is bumped or re-positioned: the image shifts vertically from now on. */
    shiftCamera(dy: number): this {
        this.segments.push({ kind: 'camera', dy })
        return this
    }

    /** The user walks out of the camera view. */
    absent(ms: number): this {
        this.segments.push({ kind: 'absent', ms })
        return this
    }

    get groundTruthReps(): number {
        return this.segments.reduce(
            (n, s) => n + (s.kind === 'reps' ? s.count : 0),
            0
        )
    }

    private startMs = 0

    frames(startMs = 0): PoseFrame[] {
        this.startMs = startMs
        const rng = new SeededRandom(this.options.seed)
        const timeline = this.timeline(rng)
        const total = timeline.at(-1)?.end ?? 0
        const step = 1000 / this.options.fps
        const frames: PoseFrame[] = []
        let occludedUntil = -1
        let occludedJoints: number[] = []
        for (let t = 0; t < total; t += step) {
            if (rng.chance(this.options.dropRate)) continue
            const jitter = rng.gaussian(step * this.options.timestampJitter)
            const at = Math.max(0, t + jitter)
            const pose = this.sample(timeline, at)
            const timestampMs = Math.round(startMs + at)
            if (pose === 'absent') {
                frames.push(this.absentFrame(timestampMs, rng))
                continue
            }
            if (t > occludedUntil && rng.chance(this.options.occlusionRate)) {
                occludedUntil = t + rng.range(100, 400)
                occludedJoints = rng.chance(0.5)
                    ? [Landmark.LEFT_KNEE, Landmark.LEFT_ANKLE]
                    : [Landmark.LEFT_WRIST, Landmark.LEFT_ELBOW]
            }
            frames.push(
                this.render(
                    timestampMs,
                    pose,
                    rng,
                    t <= occludedUntil ? occludedJoints : []
                )
            )
        }
        return frames.toSorted((a, b) => a.timestampMs - b.timestampMs)
    }

    private timeline(rng: SeededRandom): {
        start: number
        end: number
        at: (p: number) => KinematicPose | 'absent'
    }[] {
        const { model } = this.options
        const out: {
            start: number
            end: number
            at: (p: number) => KinematicPose | 'absent'
        }[] = []
        let cursor = 0
        const push = (
            ms: number,
            at: (p: number) => KinematicPose | 'absent'
        ) => {
            out.push({ start: cursor, end: cursor + ms, at })
            cursor += ms
        }
        this.cameraShifts = []
        for (const seg of this.segments) {
            if (seg.kind === 'camera') {
                this.cameraShifts.push({ at: cursor, dy: seg.dy })
                continue
            }
            if (seg.kind === 'hold') {
                const pose =
                    seg.pose === 'rest'
                        ? this.movement.rest(model)
                        : this.movement.at(model, 0.5)
                push(seg.ms, () => pose)
            } else if (seg.kind === 'absent') {
                push(seg.ms, () => 'absent')
            } else if (seg.kind === 'partial') {
                const depth = seg.depth
                push(seg.ms, (p) =>
                    this.movement.at(model, Math.sin(Math.PI * p) * depth * 0.5)
                )
            } else {
                for (let i = 0; i < seg.count; i++) {
                    const tempo =
                        seg.tempoMs *
                        (1 + rng.range(-seg.tempoJitter, seg.tempoJitter))
                    push(tempo, (p) => this.movement.at(model, p))
                    if (seg.pauseMs > 0) {
                        const rest = this.movement.rest(model)
                        push(seg.pauseMs * rng.range(0.5, 1.5), () => rest)
                    }
                }
            }
        }
        return out
    }

    private sample(
        timeline: ReturnType<SyntheticPoseStream['timeline']>,
        t: number
    ): KinematicPose | 'absent' {
        const seg =
            timeline.find((s) => t >= s.start && t < s.end) ?? timeline.at(-1)
        if (!seg) return 'absent'
        const p = (t - seg.start) / Math.max(seg.end - seg.start, 1)
        return seg.at(Math.min(Math.max(p, 0), 1))
    }

    private render(
        timestampMs: number,
        pose: KinematicPose,
        rng: SeededRandom,
        occluded: number[]
    ): PoseFrame {
        const { camera, model, noise } = this.options
        const joints = model.joints(pose)
        const t = timestampMs - this.startMs
        const dy = this.cameraShifts
            .filter((c) => c.at <= t)
            .reduce((sum, c) => sum + c.dy, 0)
        const landmarks: PosePoint[] = joints.map((j, i) => {
            // The camera sees the subject's left side; right-side joints are partly hidden.
            const farSide = i > 0 && i % 2 === 0 && i !== Landmark.NOSE
            const base = farSide ? rng.range(0.55, 0.8) : rng.range(0.9, 0.99)
            const visibility = occluded.includes(i)
                ? rng.range(0.05, 0.3)
                : base
            const p = camera.project(j, visibility)
            return {
                x: p.x + rng.gaussian(noise) / camera.aspectRatio,
                y: p.y + dy + rng.gaussian(noise),
                z: p.z,
                visibility: p.visibility,
            }
        })
        return {
            timestampMs,
            landmarks,
            aspectRatio: camera.aspectRatio,
            inferenceMs: rng.range(12, 25),
        }
    }

    private absentFrame(timestampMs: number, rng: SeededRandom): PoseFrame {
        const landmarks: PosePoint[] = Array.from(
            { length: LANDMARK_COUNT },
            () => ({
                x: rng.next(),
                y: rng.next(),
                z: 0,
                visibility: rng.range(0, 0.2),
            })
        )
        return {
            timestampMs,
            landmarks,
            aspectRatio: this.options.camera.aspectRatio,
        }
    }
}
