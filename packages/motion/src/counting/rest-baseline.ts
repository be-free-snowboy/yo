/**
 * Estimates the rest level of a height signal (e.g. hip height standing on the floor)
 * so thresholds can be expressed as rises above rest, independent of where the phone
 * stands. Calibrates from the median of the first still samples, then follows slow
 * drift (the user shuffling back) only while the counter is at rest.
 */
export class RestBaseline {
    private samples: number[] = []
    private value: number | undefined

    constructor(
        private readonly calibrationSamples = 8,
        private readonly driftRate = 0.02
    ) {}

    get isCalibrated(): boolean {
        return this.value !== undefined
    }

    get current(): number | undefined {
        return this.value
    }

    reset(): void {
        this.samples = []
        this.value = undefined
    }

    /** Explicit calibration (e.g. from the ready-pose window). */
    calibrate(value: number): void {
        this.value = value
        this.samples = []
    }

    /** Collects calibration samples; returns true once calibrated. */
    offer(value: number): boolean {
        if (this.value !== undefined) return true
        this.samples.push(value)
        if (this.samples.length >= this.calibrationSamples) {
            const sorted = this.samples.toSorted((a, b) => a - b)
            this.value = sorted[Math.floor(sorted.length / 2)]
        }
        return this.value !== undefined
    }

    /** Nudges the baseline toward a raw value observed while at rest. */
    track(rawAtRest: number): void {
        if (this.value === undefined) return
        this.value += this.driftRate * (rawAtRest - this.value)
    }
}
