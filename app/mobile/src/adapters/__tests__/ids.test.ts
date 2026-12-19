import { UuidV7IdGenerator } from '../ids/uuid-v7-id-generator'

const counterRandom = () => {
    let n = 0
    return {
        bytes: (length: number) => Uint8Array.from({ length }, () => n++ % 256),
    }
}

describe('UuidV7IdGenerator', () => {
    it('makes prefixed RFC 9562 version-7 ids', () => {
        const ids = new UuidV7IdGenerator(
            counterRandom(),
            () => 1_766_000_000_000
        )
        const id = ids.next<'Session'>('ses')
        expect(id).toMatch(
            /^ses-[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
        )
        // The first 48 bits are the millisecond timestamp.
        expect(Number.parseInt(id.slice(4, 12) + id.slice(13, 17), 16)).toBe(
            1_766_000_000_000
        )
    })

    it('sorts by creation time and never repeats', () => {
        let now = 1_000
        const ids = new UuidV7IdGenerator(counterRandom(), () => now)
        const made: string[] = []
        for (let i = 0; i < 50; i++) {
            made.push(ids.uuid())
            now += 1
        }
        expect(new Set(made).size).toBe(50)
        expect(made.toSorted()).toEqual(made)
    })
})
