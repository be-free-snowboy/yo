/** Seeded PRNG (mulberry32) so synthetic streams and tests are reproducible. */
export class SeededRandom {
    private state: number

    constructor(seed: number) {
        this.state = seed >>> 0
    }

    next(): number {
        this.state = (this.state + 0x6d2b79f5) >>> 0
        let t = this.state
        t = Math.imul(t ^ (t >>> 15), t | 1)
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }

    range(min: number, max: number): number {
        return min + (max - min) * this.next()
    }

    /** Standard normal via Box–Muller. */
    gaussian(sigma = 1): number {
        const u = Math.max(this.next(), 1e-12)
        const v = this.next()
        return sigma * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v)
    }

    chance(p: number): boolean {
        return this.next() < p
    }
}
