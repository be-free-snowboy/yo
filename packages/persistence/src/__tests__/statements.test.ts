import { describe, expect, it } from 'vitest'
import { StatementBuilder } from '../sql/statements'

describe('StatementBuilder', () => {
    const builder = new StatementBuilder('t', ['id', 'a', 'b', 'c'], {
        c: 'COALESCE(?, 0)',
    })

    it('builds INSERT with per-column placeholders', () => {
        expect(builder.insert()).toBe(
            'INSERT INTO t (id, a, b, c) VALUES (?, ?, ?, COALESCE(?, 0))'
        )
    })

    it('builds UPSERT that never overwrites the key or kept columns', () => {
        expect(builder.upsert(['id'], ['b'])).toBe(
            'INSERT INTO t (id, a, b, c) VALUES (?, ?, ?, COALESCE(?, 0)) ON CONFLICT (id) DO UPDATE SET a = excluded.a, c = excluded.c'
        )
    })

    it('orders values by column', () => {
        expect(builder.values({ c: 3, b: null, a: 'x', id: 1 })).toEqual([
            1,
            'x',
            null,
            3,
        ])
    })
})
