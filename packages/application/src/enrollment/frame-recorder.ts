import type { PoseFrame } from '@yo/motion'
import type { PoseSource } from '../ports/pose'

/**
 * Collects skeleton frames from the camera for enrollment: the reference clip and the
 * 5-rep trial. Only normalized landmarks are kept; there is no video to discard
 * (invariant 1). One recording at a time.
 */
export class FrameRecorder {
    private frames: PoseFrame[] | undefined

    constructor(private readonly pose: PoseSource) {}

    get isRecording(): boolean {
        return this.frames !== undefined
    }

    async start(): Promise<void> {
        if (this.frames) return
        const buffer: PoseFrame[] = []
        this.frames = buffer
        await this.pose.start((frame) => buffer.push(frame))
    }

    /** Stops the camera and returns the frames in time order. */
    async stop(): Promise<PoseFrame[]> {
        const frames = this.frames ?? []
        this.frames = undefined
        await this.pose.stop()
        return frames.toSorted((a, b) => a.timestampMs - b.timestampMs)
    }
}
