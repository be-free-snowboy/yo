import type { RandomSource, SdkFetch } from '@yo/ai'
import { ManualClock, MemorySecretStore } from '@yo/application/testing'
import { parseRedirect } from '../ai/auth-session'
import { FetchHttpClient } from '../ai/fetch-http-client'
import { YoLlmClientFactory } from '../ai/yo-llm-client-factory'

const response = (
    status: number,
    text: string,
    headers: Record<string, string> = {}
) =>
    ({
        status,
        text: async () => text,
        headers: {
            forEach: (fn: (v: string, k: string) => void) =>
                Object.entries(headers).forEach(([k, v]) => fn(v, k)),
        },
    }) as unknown as Response

describe('FetchHttpClient', () => {
    const request = {
        method: 'POST' as const,
        url: 'https://x',
        headers: {},
        body: '{}',
        timeoutMs: 1000,
    }

    it('resolves every HTTP status with lower-cased headers', async () => {
        const http = new FetchHttpClient(async () =>
            response(429, 'slow down', { 'Retry-After': '3' })
        )
        await expect(http.request(request)).resolves.toEqual({
            status: 429,
            headers: { 'retry-after': '3' },
            text: 'slow down',
        })
    })

    it('rejects with a transport error when no response came', async () => {
        const http = new FetchHttpClient(async () => {
            throw new TypeError('Network request failed')
        })
        await expect(http.request(request)).rejects.toMatchObject({
            kind: 'network',
        })
    })

    it('aborts after the timeout', async () => {
        jest.useFakeTimers()
        const http = new FetchHttpClient(
            (_url, init) =>
                new Promise((_resolve, reject) => {
                    init?.signal?.addEventListener('abort', () =>
                        reject(new Error('aborted'))
                    )
                })
        )
        const pending = http.request(request)
        jest.advanceTimersByTime(1001)
        await expect(pending).rejects.toMatchObject({ kind: 'timeout' })
        jest.useRealTimers()
    })
})

describe('YoLlmClientFactory', () => {
    const random: RandomSource = { bytes: (n) => new Uint8Array(n) }
    const factory = new YoLlmClientFactory({
        http: {
            request: async () => ({ status: 200, headers: {}, text: '{}' }),
        },
        fetch: (async () => response(200, '{}')) as unknown as SdkFetch,
        secrets: new MemorySecretStore(),
        clock: ManualClock.at('2026-12-18'),
        random,
        sleeper: { sleep: async () => undefined },
    })

    it('builds each provider, Anthropic with its default model', () => {
        expect(factory.create('anthropic', undefined).provider).toBe(
            'anthropic'
        )
        expect(factory.create('openai', 'gpt-x').provider).toBe('openai')
        expect(factory.create('gemini', 'gemini-x').provider).toBe('gemini')
        expect(factory.create('openrouter', 'a/b').provider).toBe('openrouter')
    })

    it('answers `unavailable` for a provider without a model, so the review falls back to rules', async () => {
        const result = await factory.create('openai', undefined).complete({
            system: '',
            user: '',
            schema: {},
            schemaName: 's',
            maxTokens: 10,
        })
        expect(result.ok ? undefined : result.error.code).toBe(
            'llm.unavailable'
        )
    })
})

describe('parseRedirect', () => {
    it('reads code and state from the OAuth callback', () => {
        expect(
            parseRedirect('yo://openrouter-callback?code=abc%3D&state=xyz')
        ).toEqual({
            code: 'abc=',
            state: 'xyz',
        })
        expect(parseRedirect('yo://openrouter-callback?code=abc')).toEqual({
            code: 'abc',
        })
        expect(
            parseRedirect('yo://openrouter-callback?error=denied')
        ).toBeUndefined()
    })
})
