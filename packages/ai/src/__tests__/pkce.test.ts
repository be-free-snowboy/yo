import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { asciiBytes, base64url } from '../openrouter/base64url'
import { OpenRouterAuth } from '../openrouter/openrouter-auth'
import { Pkce } from '../openrouter/pkce'
import { HttpTransportError } from '../ports'
import { OPENROUTER_SECRET_KEY } from '../providers/openrouter'
import {
    MemorySecretStore,
    ScriptedHttp,
    SequenceRandom,
    json,
    nodeSha256,
    type HttpStep,
} from './fixtures'

const sha256 = nodeSha256(
    (bytes) => new Uint8Array(createHash('sha256').update(bytes).digest())
)

/** RFC 7636 Appendix B. */
const RFC_OCTETS = [
    116, 24, 223, 180, 151, 153, 224, 37, 79, 250, 96, 125, 216, 173, 187, 186,
    22, 212, 37, 77, 105, 214, 191, 240, 91, 88, 5, 88, 83, 132, 141, 121,
]
const RFC_VERIFIER = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'
const RFC_CHALLENGE = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM'

describe('PKCE (RFC 7636 S256)', () => {
    const pkce = new Pkce(new SequenceRandom(RFC_OCTETS), sha256)

    it('matches the RFC 7636 Appendix B test vector', async () => {
        const verifier = pkce.createVerifier()
        expect(verifier).toBe(RFC_VERIFIER)
        expect(await pkce.challenge(verifier)).toBe(RFC_CHALLENGE)
    })

    it('encodes base64url without padding for every remainder', () => {
        expect(base64url(new Uint8Array([]))).toBe('')
        expect(base64url(new Uint8Array([0xfb]))).toBe('-w')
        expect(base64url(new Uint8Array([0xfb, 0xff]))).toBe('-_8')
        expect(base64url(new Uint8Array([0xfb, 0xff, 0xbf]))).toBe('-_-_')
        const bytes = Uint8Array.from({ length: 64 }, (_, i) => (i * 37) % 256)
        expect(base64url(bytes)).toBe(Buffer.from(bytes).toString('base64url'))
        expect(Array.from(asciiBytes('Az~'))).toEqual([65, 122, 126])
    })

    it('refuses malformed verifiers and short random output', async () => {
        await expect(pkce.challenge('short')).rejects.toThrow(/verifier/)
        expect(() =>
            new Pkce(new SequenceRandom([1, 2]), sha256).createVerifier()
        ).toThrow(/length/)
    })
})

describe('OpenRouterAuth', () => {
    const CALLBACK = 'yo://openrouter-callback'
    const random = () => new SequenceRandom([...RFC_OCTETS])

    function setup(steps: HttpStep[] = [], secrets = new MemorySecretStore()) {
        const http = new ScriptedHttp(steps)
        const auth = new OpenRouterAuth(
            { http, secrets, pkce: new Pkce(random(), sha256) },
            { callbackUrl: CALLBACK }
        )
        return { http, secrets, auth }
    }

    it('builds the authorize URL with an S256 challenge and remembers the verifier', async () => {
        const { auth, secrets } = setup()
        const start = (await auth.start()).unwrap()
        const url = new URL(start.authorizeUrl)
        expect(`${url.origin}${url.pathname}`).toBe(
            'https://openrouter.ai/auth'
        )
        expect(url.searchParams.get('callback_url')).toBe(CALLBACK)
        expect(url.searchParams.get('code_challenge')).toBe(RFC_CHALLENGE)
        expect(url.searchParams.get('code_challenge_method')).toBe('S256')
        expect(url.searchParams.get('state')).toBe(start.state)
        expect(start.authorizeUrl).not.toContain(RFC_VERIFIER)
        expect(
            JSON.parse(secrets.values.get('openrouter.pkce_pending') ?? '{}')
        ).toEqual({
            verifier: RFC_VERIFIER,
            state: start.state,
        })
    })

    it('exchanges the code with the verifier and stores the key', async () => {
        const { auth, secrets, http } = setup([
            json(200, { key: 'sk-or-v1-abc', user_id: 'u' }),
        ])
        const { state } = (await auth.start()).unwrap()
        const done = await auth.complete({ code: 'code-123', state })
        expect(done.ok).toBe(true)
        expect(secrets.values.get(OPENROUTER_SECRET_KEY)).toBe('sk-or-v1-abc')
        expect(secrets.values.has('openrouter.pkce_pending')).toBe(false)
        expect(http.requests).toHaveLength(1)
        const [request] = http.requests
        expect(request).toMatchObject({
            method: 'POST',
            url: 'https://openrouter.ai/api/v1/auth/keys',
        })
        expect(JSON.parse(request?.body ?? '')).toEqual({
            code: 'code-123',
            code_verifier: RFC_VERIFIER,
            code_challenge_method: 'S256',
        })
    })

    it('accepts a headless callback without state', async () => {
        const { auth } = setup([json(200, { key: 'k' })])
        await auth.start()
        expect((await auth.complete({ code: 'pasted' })).ok).toBe(true)
    })

    it.each([
        ['state_mismatch', [], 'other-state'],
        [
            'code_rejected',
            [json(403, { error: 'Invalid code or code_verifier' })],
            undefined,
        ],
        ['code_rejected', [json(400, {})], undefined],
        ['unavailable', [json(502, '')], undefined],
        ['invalid_response', [json(200, { nope: true })], undefined],
        ['invalid_response', [json(200, 'not json')], undefined],
        ['network', [new HttpTransportError('network')], undefined],
        ['timeout', [new HttpTransportError('timeout')], undefined],
    ] as const)('fails with %s', async (kind, steps, state) => {
        const { auth, secrets } = setup([...steps])
        await auth.start()
        const done = await auth.complete({
            code: 'c',
            ...(state ? { state } : {}),
        })
        expect(done.ok ? '' : done.error.kind).toBe(kind)
        expect(done.ok ? '' : done.error.message).not.toContain('c"')
        expect(secrets.values.has(OPENROUTER_SECRET_KEY)).toBe(false)
        expect(secrets.values.has('openrouter.pkce_pending')).toBe(false)
    })

    it('needs a pending sign-in and survives a corrupt one', async () => {
        const { auth, secrets } = setup()
        expect(
            (await auth.complete({ code: 'c' })).ok ? '' : 'no_pending'
        ).toBe('no_pending')
        secrets.values.set('openrouter.pkce_pending', '{bad')
        const corrupt = await auth.complete({ code: 'c' })
        expect(corrupt.ok ? '' : corrupt.error.kind).toBe('no_pending_sign_in')
        secrets.values.set('openrouter.pkce_pending', '[1]')
        expect((await auth.complete({ code: 'c' })).ok).toBe(false)
        secrets.values.set('openrouter.pkce_pending', '{"verifier":"v"}')
        expect((await auth.complete({ code: 'c' })).ok).toBe(false)
    })

    it('reports secure-storage failures', async () => {
        const failing = new MemorySecretStore()
        failing.failOn = 'set'
        const { auth } = setup([], failing)
        const start = await auth.start()
        expect(start.ok ? '' : start.error.kind).toBe('storage')

        const store = new MemorySecretStore()
        const second = setup([json(200, { key: 'k' })], store)
        await second.auth.start()
        store.failOn = 'set'
        const done = await second.auth.complete({ code: 'c' })
        expect(done.ok ? '' : done.error.kind).toBe('storage')

        store.failOn = 'get'
        const locked = await second.auth.complete({ code: 'c' })
        expect(locked.ok ? '' : locked.error.kind).toBe('no_pending_sign_in')
    })

    it('disconnects by deleting the key', async () => {
        const secrets = new MemorySecretStore({ [OPENROUTER_SECRET_KEY]: 'k' })
        const { auth } = setup([], secrets)
        expect((await auth.disconnect()).ok).toBe(true)
        expect(secrets.values.has(OPENROUTER_SECRET_KEY)).toBe(false)
        secrets.failOn = 'delete'
        const failed = await auth.disconnect()
        expect(failed.ok ? '' : failed.error.kind).toBe('storage')
    })
})
