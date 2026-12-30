import type { RandomSource } from '@yo/ai'
import { asId, type Id, type IdGenerator } from '@yo/domain'

const HEX = Array.from({ length: 256 }, (_, i) =>
    i.toString(16).padStart(2, '0')
)

/**
 * Fresh ids as `<prefix>-<UUID v7>` (RFC 9562): a 48-bit millisecond timestamp, then
 * random bits, so ids sort by creation time (useful in the database and in backups) and
 * never collide across devices. Randomness and time are injected (testable).
 */
export class UuidV7IdGenerator implements IdGenerator {
    constructor(
        private readonly random: RandomSource,
        private readonly now: () => number = Date.now
    ) {}

    next<Brand extends string>(prefix: string): Id<Brand> {
        return asId<Brand>(`${prefix}-${this.uuid()}`)
    }

    uuid(): string {
        const bytes = new Uint8Array(16)
        bytes.set(this.random.bytes(10), 6)
        let ms = Math.max(0, Math.floor(this.now()))
        for (let i = 5; i >= 0; i--) {
            bytes[i] = ms % 256
            ms = Math.floor(ms / 256)
        }
        bytes[6] = 0x70 | ((bytes[6] ?? 0) & 0x0f) // version 7
        bytes[8] = 0x80 | ((bytes[8] ?? 0) & 0x3f) // RFC 9562 variant
        const h = [...bytes].map((b) => HEX[b] ?? '00').join('')
        return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
    }
}
