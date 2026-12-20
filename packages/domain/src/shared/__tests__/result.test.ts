import { describe, expect, it } from 'vitest'
import { Result, UnwrapError } from '../result'

describe('Result', () => {
    it('maps and chains successes', () => {
        const r = Result.ok<number, string>(2)
            .map((n) => n * 3)
            .flatMap((n) => (n > 5 ? Result.ok(n + 1) : Result.err('small')))
        expect(r.ok && r.value).toBe(7)
        expect(r.unwrap()).toBe(7)
        expect(r.unwrapOr(0)).toBe(7)
        expect(r.mapErr((e) => `x${e}`).unwrap()).toBe(7)
        expect(r.match({ ok: (v) => `ok ${v}`, err: () => 'err' })).toBe('ok 7')
    })

    it('short-circuits failures', () => {
        const r = Result.err<string, number>('boom')
            .map((n) => n + 1)
            .flatMap(() => Result.ok(1))
        expect(r.ok).toBe(false)
        expect(r.unwrapOr(9)).toBe(9)
        expect(
            r
                .mapErr((e) => e.toUpperCase())
                .match({ ok: () => '', err: (e) => e })
        ).toBe('BOOM')
        expect(() => r.unwrap()).toThrow(UnwrapError)
    })

    it('describes non-error causes when unwrapping', () => {
        expect(() => Result.err({ code: 'x' }).unwrap()).toThrow(/"code":"x"/)
        expect(() => Result.err(new Error('bad')).unwrap()).toThrow(
            /Error: bad/
        )
        const circular: Record<string, unknown> = {}
        circular.self = circular
        expect(() => Result.err(circular).unwrap()).toThrow(/object Object/)
    })

    it('collects all results, first error wins', () => {
        expect(Result.all([Result.ok(1), Result.ok(2)]).unwrap()).toEqual([
            1, 2,
        ])
        const failed = Result.all<number, string>([
            Result.ok(1),
            Result.err('a'),
            Result.err('b'),
        ])
        expect(!failed.ok && failed.error).toBe('a')
        expect(Result.isOk(Result.ok(1))).toBe(true)
    })
})
