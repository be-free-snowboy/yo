import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { LlmRequest } from '../llm/llm-client'
import {
    ANTHROPIC_DEFAULT_MODEL,
    ANTHROPIC_FALLBACK_BETA,
    ANTHROPIC_SECRET_KEY,
    AnthropicLlmClient,
    type SdkFetch,
} from '../providers/anthropic'
import { AI_PLAN_SCHEMA, AI_PLAN_SCHEMA_NAME } from '../planning/schema'
import { MemorySecretStore, TEST_KEY, errorOf } from './fixtures'

const REQUEST: LlmRequest = {
    system: 'SYSTEM',
    user: 'USER',
    schema: AI_PLAN_SCHEMA,
    schemaName: AI_PLAN_SCHEMA_NAME,
    maxTokens: 16_000,
}
const ANSWER = {
    days: [],
    changes: [],
    weeklyFeedback: { result: 'a', strength: 'b', change: 'c' },
}

interface Captured {
    readonly url: string
    readonly method: string
    readonly headers: Headers
    readonly body: Record<string, unknown>
}

function message(overrides: Record<string, unknown> = {}) {
    return {
        id: 'msg_01',
        type: 'message',
        role: 'assistant',
        model: 'claude-opus-5-5',
        content: [{ type: 'text', text: JSON.stringify(ANSWER) }],
        stop_reason: 'end_turn',
        stop_sequence: null,
        stop_details: null,
        usage: { input_tokens: 10, output_tokens: 20 },
        ...overrides,
    }
}

const reply = (
    status: number,
    body: unknown,
    headers: Record<string, string> = {}
) =>
    new Response(JSON.stringify(body), {
        status,
        headers: {
            'content-type': 'application/json',
            'request-id': 'req_1',
            ...headers,
        },
    })

const apiError = (
    status: number,
    type: string,
    headers: Record<string, string> = {}
) =>
    reply(
        status,
        { type: 'error', error: { type, message: `rejected ${TEST_KEY}` } },
        headers
    )

/** A fake `fetch` answering from a script and recording each request. */
function fakeFetch(...script: (Response | Error | 'hang')[]) {
    const calls: Captured[] = []
    const fetch: SdkFetch = async (input, init) => {
        const url =
            typeof input === 'string'
                ? input
                : input instanceof URL
                  ? input.href
                  : input.url
        calls.push({
            url,
            method: init?.method ?? 'GET',
            headers: new Headers(init?.headers),
            body: JSON.parse(String(init?.body ?? '{}')) as Record<
                string,
                unknown
            >,
        })
        const step = script.shift() ?? reply(200, message())
        if (step === 'hang')
            return new Promise<Response>((_, reject) => {
                init?.signal?.addEventListener('abort', () =>
                    reject(
                        new DOMException(
                            'The operation was aborted.',
                            'AbortError'
                        )
                    )
                )
            })
        if (step instanceof Error) throw step
        return step
    }
    return { fetch, calls }
}

/** The key as the SDK sends it (`x-api-key`, or a bearer token on newer API versions). */
const sentKey = (call: Captured | undefined) =>
    call?.headers.get('x-api-key') ??
    call?.headers.get('authorization')?.replace(/^Bearer /, '')

function client(
    fetch: SdkFetch,
    options: Partial<ConstructorParameters<typeof AnthropicLlmClient>[0]> = {}
) {
    return new AnthropicLlmClient({
        secrets: new MemorySecretStore({ [ANTHROPIC_SECRET_KEY]: TEST_KEY }),
        fetch,
        maxRetries: 0,
        ...options,
    })
}

describe('AnthropicLlmClient', () => {
    beforeEach(() => {
        // The package must never fall back to an ambient fetch.
        vi.stubGlobal('fetch', () => {
            throw new Error('global fetch used')
        })
    })
    afterEach(() => vi.unstubAllGlobals())

    it('sends a beta Messages request with fallbacks, effort and a JSON-schema format', async () => {
        const { fetch, calls } = fakeFetch()
        const out = await client(fetch).complete(REQUEST)
        expect(out.ok).toBe(true)
        expect(calls).toHaveLength(1)
        const [call] = calls
        expect(call?.method).toBe('POST')
        expect(call?.url).toMatch(
            /^https:\/\/api\.anthropic\.com\/v1\/messages(\?beta=true)?$/
        )
        expect(sentKey(call)).toBe(TEST_KEY)
        expect(JSON.stringify(call?.body)).not.toContain(TEST_KEY)
        expect(call?.headers.get('anthropic-beta')).toBe(
            ANTHROPIC_FALLBACK_BETA
        )
        expect(
            call?.headers.get('anthropic-dangerous-direct-browser-access')
        ).toBeNull()
        expect(call?.body).toEqual({
            model: ANTHROPIC_DEFAULT_MODEL,
            max_tokens: 16_000,
            fallbacks: 'default',
            output_config: {
                effort: 'medium',
                format: { type: 'json_schema', schema: AI_PLAN_SCHEMA },
            },
            system: 'SYSTEM',
            messages: [{ role: 'user', content: 'USER' }],
        })
        for (const banned of [
            'thinking',
            'temperature',
            'top_p',
            'top_k',
            'betas',
        ])
            expect(call?.body, banned).not.toHaveProperty(banned)
        expect(ANTHROPIC_DEFAULT_MODEL).toBe('claude-opus-5-5')
    })

    it('returns the parsed JSON and the model that answered (after a fallback)', async () => {
        const { fetch } = fakeFetch(
            reply(
                200,
                message({
                    model: 'claude-opus-4-8',
                    content: [
                        {
                            type: 'fallback',
                            from: { model: 'claude-opus-5-5' },
                            to: { model: 'claude-opus-4-8' },
                        },
                        { type: 'text', text: JSON.stringify(ANSWER) },
                    ],
                })
            )
        )
        const out = await client(fetch).complete(REQUEST)
        expect(out.ok && out.value).toEqual({
            json: ANSWER,
            model: 'claude-opus-4-8',
        })
    })

    it('uses a model the user picked', async () => {
        const { fetch, calls } = fakeFetch()
        await client(fetch, { model: 'claude-sonnet-5-5' }).complete(REQUEST)
        expect(calls[0]?.body['model']).toBe('claude-sonnet-5-5')
    })

    it.each([
        ['refusal', 'refused'],
        ['max_tokens', 'invalid_response'],
    ] as const)(
        'checks stop_reason %s before reading content',
        async (stop, kind) => {
            const { fetch } = fakeFetch(
                reply(
                    200,
                    message({
                        stop_reason: stop,
                        stop_details:
                            stop === 'refusal'
                                ? {
                                      type: 'refusal',
                                      category: 'cyber',
                                      explanation: null,
                                  }
                                : null,
                    })
                )
            )
            const out = await client(fetch).complete(REQUEST)
            expect(out.ok ? '' : out.error.kind).toBe(kind)
        }
    )

    it.each([
        ['no text block', message({ content: [] })],
        [
            'text that is not JSON',
            message({ content: [{ type: 'text', text: 'Sure! Here is' }] }),
        ],
    ])('rejects %s as invalid_response', async (_, body) => {
        const out = await client(fakeFetch(reply(200, body)).fetch).complete(
            REQUEST
        )
        expect(out.ok ? '' : out.error.kind).toBe('invalid_response')
    })

    it.each([
        [401, 'authentication_error', 'auth'],
        [403, 'permission_error', 'auth'],
        [429, 'rate_limit_error', 'rate_limited'],
        [500, 'api_error', 'unavailable'],
        [529, 'overloaded_error', 'unavailable'],
        [400, 'invalid_request_error', 'unavailable'],
        [404, 'not_found_error', 'unavailable'],
    ] as const)(
        'maps HTTP %i (%s) to %s without leaking the key',
        async (status, type, kind) => {
            const out = await client(
                fakeFetch(apiError(status, type)).fetch
            ).complete(REQUEST)
            const error = errorOf(out)
            expect(error.kind).toBe(kind)
            expect(error.status).toBe(status)
            expect(error.message).not.toContain(TEST_KEY)
            expect(JSON.stringify(error.details)).not.toContain(TEST_KEY)
            expect(error.details).toEqual({
                provider: 'anthropic',
                status,
            })
        }
    )

    it('maps a connection failure to network and a timeout to timeout', async () => {
        const network = await client(
            fakeFetch(new TypeError('fetch failed')).fetch
        ).complete(REQUEST)
        expect(network.ok ? '' : network.error.kind).toBe('network')
        const timeout = await client(fakeFetch('hang').fetch, {
            timeoutMs: 20,
        }).complete(REQUEST)
        expect(timeout.ok ? '' : timeout.error.kind).toBe('timeout')
    })

    it('leaves retries to the SDK (default maxRetries) without a second loop', async () => {
        const { fetch, calls } = fakeFetch(
            apiError(529, 'overloaded_error', { 'retry-after-ms': '1' }),
            apiError(529, 'overloaded_error', { 'retry-after-ms': '1' }),
            apiError(529, 'overloaded_error', { 'retry-after-ms': '1' }),
            reply(200, message())
        )
        const out = await client(fetch, {
            maxRetries: undefined as never,
        }).complete(REQUEST)
        expect(out.ok ? '' : out.error.kind).toBe('unavailable')
        expect(calls).toHaveLength(3)
        expect(
            calls.map((c) => c.headers.get('x-stainless-retry-count'))
        ).toEqual(['0', '1', '2'])
    })

    it('reads the key at call time and fails with auth when none is stored', async () => {
        const secrets = new MemorySecretStore()
        const { fetch, calls } = fakeFetch()
        const anthropic = new AnthropicLlmClient({
            secrets,
            fetch,
            maxRetries: 0,
        })
        const out = await anthropic.complete(REQUEST)
        expect(out.ok ? '' : out.error.kind).toBe('auth')
        expect(calls).toHaveLength(0)
        secrets.values.set(ANTHROPIC_SECRET_KEY, 'second-key')
        expect((await anthropic.complete(REQUEST)).ok).toBe(true)
        expect(sentKey(calls[0])).toBe('second-key')
        secrets.failOn = 'get'
        const locked = await anthropic.complete(REQUEST)
        expect(locked.ok ? '' : locked.error.kind).toBe('unavailable')
    })

    it('maps an unexpected non-API error to unavailable', async () => {
        const anthropic = new AnthropicLlmClient({
            secrets: new MemorySecretStore({
                [ANTHROPIC_SECRET_KEY]: TEST_KEY,
            }),
            fetch: fakeFetch().fetch,
            maxRetries: -1,
        })
        const out = await anthropic.complete(REQUEST)
        expect(out.ok ? '' : out.error.kind).toBe('unavailable')
    })
})
