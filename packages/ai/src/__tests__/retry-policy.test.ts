import { describe, expect, it } from 'vitest'
import { HttpTransportError, type RandomSource } from '../ports'
import {
    isRetryableStatus,
    kindForStatus,
    parseRetryAfter,
} from '../llm/http-status'
import { RetryPolicy } from '../llm/retry-policy'
import {
    FixedRandom,
    RecordingSleeper,
    ScriptedHttp,
    SequenceRandom,
    fixedClock,
    json,
    type HttpStep,
} from './fixtures'

const NOW = Date.UTC(2026, 11, 19, 12, 0, 0)

function setup(
    steps: HttpStep[],
    random: RandomSource = new FixedRandom(0x80),
    options = {}
) {
    const sleeper = new RecordingSleeper()
    const http = new ScriptedHttp(steps)
    const policy = new RetryPolicy(
        { sleeper, random, clock: fixedClock(NOW) },
        options
    )
    const run = () =>
        policy.run(() =>
            http.request({
                method: 'GET',
                url: 'https://x.test',
                headers: {},
                timeoutMs: 1000,
            })
        )
    return { sleeper, http, run }
}

describe('RetryPolicy', () => {
    it('returns the first success without waiting', async () => {
        const { sleeper, http, run } = setup([json(200, {})])
        const out = await run()
        expect(out.ok && out.value.status).toBe(200)
        expect(http.requests).toHaveLength(1)
        expect(sleeper.waits).toEqual([])
    })

    it('retries 429/5xx/network/timeout with exponential backoff and full jitter, at most 3 attempts', async () => {
        const { sleeper, http, run } = setup(
            [
                json(503, ''),
                new HttpTransportError('timeout'),
                json(500, ''),
                json(200, {}),
            ],
            new SequenceRandom([0x80, 0, 0, 0])
        )
        const out = await run()
        expect(http.requests).toHaveLength(3)
        expect(out.ok && out.value.status).toBe(500)
        // random = 0.5 → half of the window: 500·2⁰, 500·2¹.
        expect(sleeper.waits).toEqual([250, 500])
    })

    it('draws jitter from the whole window [0, cap)', async () => {
        const zero = setup(
            [json(429, ''), json(429, ''), json(200, {})],
            new FixedRandom(0)
        )
        await zero.run()
        expect(zero.sleeper.waits).toEqual([0, 0])
        const top = setup(
            [json(502, ''), json(502, ''), json(200, {})],
            new FixedRandom(0xff)
        )
        await top.run()
        expect(top.sleeper.waits).toEqual([499, 999])
        const capped = setup(
            [json(502, ''), json(502, ''), json(200, {})],
            new SequenceRandom([0xff, 0xff, 0xff, 0xff]),
            {
                baseDelayMs: 600,
                maxDelayMs: 1000,
            }
        )
        await capped.run()
        expect(capped.sleeper.waits).toEqual([599, 999])
    })

    it('honours Retry-After in seconds and as an HTTP-date', async () => {
        const date = new Date(NOW + 7000).toUTCString()
        const { sleeper, run } = setup([
            json(429, '', { 'retry-after': '3' }),
            json(503, '', { 'retry-after': date }),
            json(200, {}),
        ])
        const out = await run()
        expect(out.ok && out.value.status).toBe(200)
        expect(sleeper.waits).toEqual([3000, 7000])
    })

    it('gives up instead of waiting for a Retry-After above the cap', async () => {
        const { sleeper, http, run } = setup([
            json(429, '', { 'retry-after': '120' }),
            json(200, {}),
        ])
        const out = await run()
        expect(out.ok && out.value.status).toBe(429)
        expect(http.requests).toHaveLength(1)
        expect(sleeper.waits).toEqual([])
    })

    it.each([400, 401, 403, 404, 422])('does not retry %i', async (status) => {
        const { http, run } = setup([json(status, ''), json(200, {})])
        const out = await run()
        expect(out.ok && out.value.status).toBe(status)
        expect(http.requests).toHaveLength(1)
    })

    it('reports the last transport failure, treating unknown rejections as network failures', async () => {
        const { run } = setup([
            new HttpTransportError('network'),
            new HttpTransportError('network'),
            new HttpTransportError('timeout'),
        ])
        const out = await run()
        expect(!out.ok && out.error.kind).toBe('timeout')
        const odd = setup([])
        const failed = await odd.run()
        expect(!failed.ok && failed.error.kind).toBe('network')
    })

    it('rejects impossible configurations as programmer errors', () => {
        const ports = {
            sleeper: new RecordingSleeper(),
            random: new FixedRandom(),
            clock: fixedClock(0),
        }
        expect(() => new RetryPolicy(ports, { maxAttempts: 4 })).toThrow(
            /maxAttempts/
        )
        expect(() => new RetryPolicy(ports, { maxAttempts: 0 })).toThrow(
            /maxAttempts/
        )
        expect(
            () => new RetryPolicy(ports, { baseDelayMs: 10, maxDelayMs: 5 })
        ).toThrow(/delays/)
        expect(new RetryPolicy(ports, { maxAttempts: 1 })).toBeInstanceOf(
            RetryPolicy
        )
    })
})

describe('http status helpers', () => {
    it('classifies statuses', () => {
        expect([401, 403, 429, 408, 500, 404].map(kindForStatus)).toEqual([
            'auth',
            'auth',
            'rate_limited',
            'timeout',
            'unavailable',
            'unavailable',
        ])
        expect([408, 429, 500, 599, 400, 600].map(isRetryableStatus)).toEqual([
            true,
            true,
            true,
            true,
            false,
            false,
        ])
    })

    it('parses Retry-After', () => {
        const clock = fixedClock(NOW)
        expect(parseRetryAfter(undefined, clock)).toBeUndefined()
        expect(parseRetryAfter(' 2 ', clock)).toBe(2000)
        expect(parseRetryAfter('soon', clock)).toBeUndefined()
        expect(parseRetryAfter(new Date(NOW - 5000).toUTCString(), clock)).toBe(
            0
        )
    })
})
