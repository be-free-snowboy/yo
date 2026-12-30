import { describe, expect, it } from 'vitest'
import { Base64 } from '../codec/base64'
import { D } from '../codec/decoder'
import { Float32Blob } from '../codec/float32-blob'

describe('Decoder', () => {
    const person = D.object({
        name: D.string(),
        age: D.integer(),
        score: D.number().optional(),
        tags: D.array(D.oneOf(['a', 'b'])),
        active: D.boolean(),
    })

    it('decodes valid input, keeping optional fields absent and dropping unknown keys', () => {
        expect(
            person
                .decode({ name: '김', age: 3, tags: ['a'], active: true, x: 1 })
                .unwrap()
        ).toEqual({ name: '김', age: 3, tags: ['a'], active: true })
        const withScore = person
            .decode({ name: 'n', age: 1, score: 0.5, tags: [], active: false })
            .unwrap()
        expect(withScore.score).toBe(0.5)
    })

    it.each([
        [null, '$', 'expected object, got null'],
        [[], '$', 'expected object, got array'],
        [{ age: 1 }, '$.name', 'is required'],
        [{ name: 1 }, '$.name', 'expected string, got number'],
        [{ name: 'n', age: 1.5 }, '$.age', 'expected integer, got 1.5'],
        [
            { name: 'n', age: 1, score: Number.NaN },
            '$.score',
            'expected finite number, got number',
        ],
        [
            { name: 'n', age: 1, tags: 'a' },
            '$.tags',
            'expected array, got string',
        ],
        [
            { name: 'n', age: 1, tags: ['a', 'c'] },
            '$.tags[1]',
            'expected one of "a", "b", got "c"',
        ],
        [
            { name: 'n', age: 1, tags: [], active: 'yes' },
            '$.active',
            'expected boolean, got string',
        ],
    ])('reports %j at %s', (input, path, message) => {
        expect(
            person.decode(input).match({ ok: () => null, err: (e) => e })
        ).toEqual({ path, message })
    })

    it('reports a missing oneOf value as undefined', () => {
        const error = D.oneOf(['x']).decode(undefined)
        expect(error.ok).toBe(false)
        expect(error.match({ ok: () => '', err: (e) => e.message })).toMatch(
            /got undefined/
        )
    })

    it('decodes exact-key records', () => {
        const days = D.record(['mon', 'tue'], D.integer())
        expect(days.decode({ mon: 1, tue: 2 }).unwrap()).toEqual({
            mon: 1,
            tue: 2,
        })
        expect(days.decode({ mon: 1, tue: 2, wed: 3 }).ok).toBe(false)
        expect(days.decode({ mon: 1 }).ok).toBe(false)
        expect(days.decode('x').ok).toBe(false)
    })

    it('tries union alternatives in order and maps values', () => {
        const value = D.union(
            D.integer().map((n) => `int:${n}`),
            D.string()
        )
        expect(value.decode(3).unwrap()).toBe('int:3')
        expect(value.decode('s').unwrap()).toBe('s')
        expect(value.decode(true).ok).toBe(false)
        expect(D.union<number>().decode(1).ok).toBe(false)
        expect(D.unknown().decode(undefined).ok).toBe(true)
    })

    it('reports the first failing optional field', () => {
        const shape = D.object({ a: D.string().optional() })
        expect(shape.decode({ a: 1 }).ok).toBe(false)
    })
})

describe('Base64', () => {
    it('matches the platform encoder for every length and byte value', () => {
        for (let length = 0; length < 70; length++) {
            const bytes = Uint8Array.from(
                { length },
                (_, i) => (i * 37 + length * 11) % 256
            )
            const encoded = Base64.encode(bytes)
            expect(encoded).toBe(Buffer.from(bytes).toString('base64'))
            expect([...Base64.decode(encoded).unwrap()]).toEqual([...bytes])
        }
        const all = Uint8Array.from({ length: 256 }, (_, i) => i)
        expect(Base64.encode(all)).toBe(Buffer.from(all).toString('base64'))
    })

    it.each(['abc', 'ab$=', 'a=bc', '=abc', 'ab=c', 'a===', 'abcd=', '===='])(
        'rejects %j',
        (text) => {
            expect(Base64.decode(text).ok).toBe(false)
        }
    )
})

describe('Float32Blob', () => {
    it('round-trips bit-exact in little-endian order, special values included', () => {
        const values = new Float32Array([
            -0,
            0,
            1.401298464324817e-45,
            3.4028234663852886e38,
            Number.POSITIVE_INFINITY,
            Number.NaN,
            Math.fround(0.1),
            -123.5,
        ])
        const bytes = Float32Blob.encode(values)
        expect([...bytes.subarray(0, 4)]).toEqual([0, 0, 0, 0x80])
        expect([...bytes.subarray(28, 32)]).toEqual([0, 0, 0xf7, 0xc2])
        const back = Float32Blob.decode(bytes).unwrap()
        expect(new Uint8Array(back.buffer)).toEqual(
            new Uint8Array(values.buffer)
        )
    })

    it('decodes from an offset view and rejects partial floats', () => {
        const backing = new Uint8Array(12)
        backing.set(Float32Blob.encode(new Float32Array([2.5])), 4)
        expect([
            ...Float32Blob.decode(backing.subarray(4, 8)).unwrap(),
        ]).toEqual([2.5])
        expect(Float32Blob.decode(new Uint8Array(5)).ok).toBe(false)
    })
})
