import { describe, expect, it } from 'vitest'
import { HttpTransportError } from '../ports'
import { RetryPolicy } from '../llm/retry-policy'
import type { LlmClient, LlmRequest } from '../llm/llm-client'
import { GEMINI_SECRET_KEY, GeminiLlmClient } from '../providers/gemini'
import { OPENAI_SECRET_KEY, OpenAiLlmClient } from '../providers/openai'
import {
    OPENROUTER_SECRET_KEY,
    OpenRouterLlmClient,
} from '../providers/openrouter'
import { AI_PLAN_SCHEMA, AI_PLAN_SCHEMA_NAME } from '../planning/schema'
import {
    FixedRandom,
    MemorySecretStore,
    RecordingSleeper,
    ScriptedHttp,
    TEST_KEY,
    fixedClock,
    json,
    type HttpStep,
    errorOf,
} from './fixtures'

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

type Kind = 'openai' | 'gemini' | 'openrouter'
const SECRET: Record<Kind, string> = {
    openai: OPENAI_SECRET_KEY,
    gemini: GEMINI_SECRET_KEY,
    openrouter: OPENROUTER_SECRET_KEY,
}

function make(
    kind: Kind,
    steps: HttpStep[],
    secrets = new MemorySecretStore({ [SECRET[kind]]: TEST_KEY })
) {
    const http = new ScriptedHttp(steps)
    const sleeper = new RecordingSleeper()
    const retry = new RetryPolicy({
        sleeper,
        random: new FixedRandom(0),
        clock: fixedClock(0),
    })
    const deps = { http, secrets, retry }
    const options = { model: 'model-x', timeoutMs: 5000 }
    const client: LlmClient =
        kind === 'openai'
            ? new OpenAiLlmClient(deps, options)
            : kind === 'gemini'
              ? new GeminiLlmClient(deps, options)
              : new OpenRouterLlmClient(deps, options)
    return { client, http, sleeper }
}

/** A successful 2xx body carrying `text` in each provider's format. */
function success(kind: Kind, text: string): HttpStep {
    if (kind === 'openai')
        return json(200, {
            model: 'gpt-x-2026',
            status: 'completed',
            output: [
                { type: 'reasoning', summary: [] },
                { type: 'message', content: [{ type: 'output_text', text }] },
            ],
        })
    if (kind === 'gemini')
        return json(200, {
            modelVersion: 'gemini-x-001',
            candidates: [
                {
                    finishReason: 'STOP',
                    content: {
                        parts: [{ text: 'thinking…', thought: true }, { text }],
                    },
                },
            ],
        })
    return json(200, {
        model: 'vendor/model-x',
        choices: [
            {
                finish_reason: 'stop',
                message: { role: 'assistant', content: text },
            },
        ],
    })
}

describe.each(['openai', 'gemini', 'openrouter'] as const)(
    '%s client',
    (kind) => {
        it('returns the parsed JSON and the answering model', async () => {
            const { client, http } = make(kind, [
                success(kind, JSON.stringify(ANSWER)),
            ])
            const out = await client.complete(REQUEST)
            expect(out.unwrap().json).toEqual(ANSWER)
            expect(out.ok && out.value.model).toBe(
                {
                    openai: 'gpt-x-2026',
                    gemini: 'gemini-x-001',
                    openrouter: 'vendor/model-x',
                }[kind]
            )
            expect(http.requests).toHaveLength(1)
            expect(http.requests[0]?.timeoutMs).toBe(5000)
            expect(client.provider).toBe(kind)
        })

        it('reads the key at call time and fails with auth when none is stored', async () => {
            const secrets = new MemorySecretStore()
            const { client, http } = make(kind, [success(kind, '{}')], secrets)
            const missing = await client.complete(REQUEST)
            expect(missing.ok ? '' : missing.error.kind).toBe('auth')
            expect(http.requests).toHaveLength(0)
            secrets.values.set(SECRET[kind], TEST_KEY)
            expect((await client.complete(REQUEST)).ok).toBe(true)
        })

        it('reports a locked secure store as unavailable', async () => {
            const secrets = new MemorySecretStore()
            secrets.failOn = 'get'
            const out = await make(kind, [], secrets).client.complete(REQUEST)
            expect(out.ok ? '' : out.error.kind).toBe('unavailable')
        })

        it.each([
            [401, 'auth'],
            [403, 'auth'],
            [429, 'rate_limited'],
            [500, 'unavailable'],
            [404, 'unavailable'],
            [408, 'timeout'],
        ] as const)(
            'maps HTTP %i to %s after the retry policy',
            async (status, expected) => {
                const steps = [
                    json(status, { error: { message: `bad key ${TEST_KEY}` } }),
                    json(status, {}),
                    json(status, {}),
                ]
                const { client, http } = make(kind, steps)
                const out = await client.complete(REQUEST)
                const error = errorOf(out)
                expect(error.kind).toBe(expected)
                expect(error.status).toBe(status)
                expect(error.message).not.toContain(TEST_KEY)
                expect(JSON.stringify(error.details)).not.toContain(TEST_KEY)
                expect(http.requests).toHaveLength(
                    [408, 429, 500].includes(status) ? 3 : 1
                )
            }
        )

        it.each([
            ['network', 'network'],
            ['timeout', 'timeout'],
        ] as const)('maps a %s failure', async (failure, expected) => {
            const fail = new HttpTransportError(failure)
            const out = await make(kind, [fail, fail, fail]).client.complete(
                REQUEST
            )
            expect(out.ok ? '' : out.error.kind).toBe(expected)
        })

        it('recovers when a retry succeeds', async () => {
            const { client, sleeper } = make(kind, [
                json(503, {}),
                success(kind, JSON.stringify(ANSWER)),
            ])
            expect((await client.complete(REQUEST)).ok).toBe(true)
            expect(sleeper.waits).toHaveLength(1)
        })

        it.each([
            ['a body that is not JSON', json(200, 'oops')],
            ['a body of the wrong shape', json(200, [1])],
            ['an answer that is not JSON', 'TEXT:not json'],
            ['an empty answer', 'TEXT:'],
        ])('rejects %s as invalid_response', async (_, step) => {
            const s =
                typeof step === 'string' ? success(kind, step.slice(5)) : step
            const out = await make(kind, [s]).client.complete(REQUEST)
            expect(out.ok ? '' : out.error.kind).toBe('invalid_response')
        })

        it('accepts an answer wrapped in a Markdown code fence', async () => {
            const out = await make(kind, [
                success(kind, '```json\n{"a":1}\n```'),
            ]).client.complete(REQUEST)
            expect(out.ok && out.value.json).toEqual({ a: 1 })
        })

        it('puts the key only into a header', async () => {
            const { client, http } = make(kind, [success(kind, '{}')])
            await client.complete(REQUEST)
            const request = http.requests[0]
            expect(request?.url).not.toContain(TEST_KEY)
            expect(request?.body).not.toContain(TEST_KEY)
            expect(Object.values(request?.headers ?? {}).join(' ')).toContain(
                TEST_KEY
            )
        })
    }
)

describe('OpenAI request and answers', () => {
    it('sends a Responses API request with a strict JSON schema and no storage', async () => {
        const { client, http } = make('openai', [success('openai', '{}')])
        await client.complete(REQUEST)
        const request = http.requests[0]
        expect(request).toMatchObject({
            method: 'POST',
            url: 'https://api.openai.com/v1/responses',
            headers: {
                authorization: `Bearer ${TEST_KEY}`,
                'content-type': 'application/json',
            },
        })
        expect(JSON.parse(request?.body ?? '')).toEqual({
            model: 'model-x',
            instructions: 'SYSTEM',
            input: 'USER',
            max_output_tokens: 16_000,
            store: false,
            text: {
                format: {
                    type: 'json_schema',
                    name: AI_PLAN_SCHEMA_NAME,
                    schema: AI_PLAN_SCHEMA,
                    strict: true,
                },
            },
        })
    })

    it.each([
        [
            'a refusal part',
            {
                output: [
                    {
                        type: 'message',
                        content: [{ type: 'refusal', refusal: 'no' }],
                    },
                ],
            },
            'refused',
        ],
        [
            'a content filter stop',
            {
                status: 'incomplete',
                incomplete_details: { reason: 'content_filter' },
            },
            'refused',
        ],
        [
            'a token-limit stop',
            {
                status: 'incomplete',
                incomplete_details: { reason: 'max_output_tokens' },
            },
            'invalid_response',
        ],
        [
            'an incomplete answer without details',
            { status: 'incomplete' },
            'invalid_response',
        ],
        [
            'no message',
            {
                output: [
                    null,
                    {
                        type: 'message',
                        content: [null, { type: 'output_text' }],
                    },
                ],
            },
            'invalid_response',
        ],
    ])('maps %s', async (_, body, kind) => {
        const out = await make('openai', [json(200, body)]).client.complete(
            REQUEST
        )
        expect(out.ok ? '' : out.error.kind).toBe(kind)
    })

    it('falls back to the configured model name', async () => {
        const body = {
            output: [
                {
                    type: 'message',
                    content: [{ type: 'output_text', text: '{}' }],
                },
            ],
        }
        const out = await make('openai', [json(200, body)]).client.complete(
            REQUEST
        )
        expect(out.ok && out.value.model).toBe('model-x')
    })
})

describe('Gemini request and answers', () => {
    it('sends generateContent with a JSON response format and the key in x-goog-api-key', async () => {
        const { client, http } = make('gemini', [success('gemini', '{}')])
        await client.complete(REQUEST)
        const request = http.requests[0]
        expect(request?.url).toBe(
            'https://generativelanguage.googleapis.com/v1beta/models/model-x:generateContent'
        )
        expect(request?.headers).toEqual({
            'x-goog-api-key': TEST_KEY,
            'content-type': 'application/json',
        })
        expect(JSON.parse(request?.body ?? '')).toEqual({
            systemInstruction: { parts: [{ text: 'SYSTEM' }] },
            contents: [{ role: 'user', parts: [{ text: 'USER' }] }],
            generationConfig: {
                maxOutputTokens: 16_000,
                responseFormat: {
                    text: {
                        mimeType: 'APPLICATION_JSON',
                        schema: AI_PLAN_SCHEMA,
                    },
                },
            },
        })
    })

    it.each([
        [
            'a blocked prompt',
            { promptFeedback: { blockReason: 'SAFETY' } },
            'refused',
        ],
        [
            'a safety stop',
            { candidates: [{ finishReason: 'SAFETY' }] },
            'refused',
        ],
        [
            'a token-limit stop',
            {
                candidates: [
                    {
                        finishReason: 'MAX_TOKENS',
                        content: { parts: [{ text: '{' }] },
                    },
                ],
            },
            'invalid_response',
        ],
        ['no candidate', { candidates: [] }, 'invalid_response'],
        [
            'no content',
            { candidates: [{ finishReason: 'STOP' }] },
            'invalid_response',
        ],
    ])('maps %s', async (_, body, kind) => {
        const out = await make('gemini', [json(200, body)]).client.complete(
            REQUEST
        )
        expect(out.ok ? '' : out.error.kind).toBe(kind)
    })

    it('treats 400 API_KEY_INVALID as auth and other 400s as unavailable', async () => {
        const invalidKey = json(400, {
            error: {
                code: 400,
                status: 'INVALID_ARGUMENT',
                details: [
                    {
                        '@type': 'type.googleapis.com/google.rpc.ErrorInfo',
                        reason: 'API_KEY_INVALID',
                    },
                ],
            },
        })
        const auth = await make('gemini', [invalidKey]).client.complete(REQUEST)
        expect(auth.ok ? '' : auth.error.kind).toBe('auth')
        for (const body of [
            { error: { code: 400, details: [{ reason: 'OTHER' }] } },
            'not json',
            [1],
        ]) {
            const other = await make('gemini', [
                json(400, body),
            ]).client.complete(REQUEST)
            expect(other.ok ? '' : other.error.kind).toBe('unavailable')
        }
    })

    it('url-encodes the model id and falls back to it as the answering model', async () => {
        const body = {
            candidates: [{ content: { parts: [{ text: '{}' }, 'odd'] } }],
        }
        const { client, http } = make('gemini', [json(200, body)])
        const out = await client.complete(REQUEST)
        expect(out.ok && out.value.model).toBe('model-x')
        expect(http.requests[0]?.url).toContain(
            '/models/model-x:generateContent'
        )
    })
})

describe('OpenRouter request and answers', () => {
    it('sends chat completions with json_schema and privacy-preserving routing', async () => {
        const { client, http } = make('openrouter', [
            success('openrouter', '{}'),
        ])
        await client.complete(REQUEST)
        const request = http.requests[0]
        expect(request?.url).toBe(
            'https://openrouter.ai/api/v1/chat/completions'
        )
        expect(request?.headers).toEqual({
            authorization: `Bearer ${TEST_KEY}`,
            'content-type': 'application/json',
        })
        expect(JSON.parse(request?.body ?? '')).toEqual({
            model: 'model-x',
            messages: [
                { role: 'system', content: 'SYSTEM' },
                { role: 'user', content: 'USER' },
            ],
            max_tokens: 16_000,
            response_format: {
                type: 'json_schema',
                json_schema: {
                    name: AI_PLAN_SCHEMA_NAME,
                    strict: true,
                    schema: AI_PLAN_SCHEMA,
                },
            },
            provider: { require_parameters: true, data_collection: 'deny' },
        })
    })

    it.each([
        [
            'an error object in a 200',
            { error: { code: 502, message: 'upstream' } },
            'unavailable',
        ],
        [
            'a content filter',
            {
                choices: [
                    {
                        finish_reason: 'content_filter',
                        message: { content: '' },
                    },
                ],
            },
            'refused',
        ],
        [
            'a refusal',
            {
                choices: [
                    {
                        finish_reason: 'stop',
                        message: { content: null, refusal: 'no' },
                    },
                ],
            },
            'refused',
        ],
        [
            'a length stop',
            {
                choices: [
                    { finish_reason: 'length', message: { content: '{' } },
                ],
            },
            'invalid_response',
        ],
        ['no choices', { choices: [] }, 'invalid_response'],
        [
            'no message',
            { choices: [{ finish_reason: 'stop' }] },
            'invalid_response',
        ],
    ])('maps %s', async (_, body, kind) => {
        const out = await make('openrouter', [json(200, body)]).client.complete(
            REQUEST
        )
        expect(out.ok ? '' : out.error.kind).toBe(kind)
    })

    it('falls back to the configured model name', async () => {
        const out = await make('openrouter', [
            json(200, { choices: [{ message: { content: '{}' } }] }),
        ]).client.complete(REQUEST)
        expect(out.ok && out.value.model).toBe('model-x')
    })
})
