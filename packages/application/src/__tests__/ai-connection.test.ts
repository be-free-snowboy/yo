import {
    OPENROUTER_SECRET_KEY,
    OpenRouterAuth,
    Pkce,
    type HttpRequest,
} from '@yo/ai'
import { describe, expect, it } from 'vitest'
import { AI_SECRET_KEYS, ConnectOpenRouter } from '../ai/ai-connection'
import { SettingKeys } from '../shared/setting-keys'
import { createTestApplication } from '../testing'

describe('AI connection (AI 연결; keys only in the secure store)', () => {
    it('stores an API key in the secure store and the provider and model in settings', async () => {
        const t = createTestApplication()
        const r = (
            await t.app.saveAiApiKey.execute({
                provider: 'anthropic',
                apiKey: '  sk-ant-test-key  ',
            })
        ).unwrap()
        expect(r).toEqual({
            provider: 'anthropic',
            model: 'claude-opus-5-5',
            connected: true,
        })
        expect(t.secrets.values.get(AI_SECRET_KEYS.anthropic)).toBe(
            'sk-ant-test-key'
        )
        expect(await t.repos.settings.get(SettingKeys.aiProvider)).toBe(
            'anthropic'
        )
        // Never in settings (they are backed up).
        expect(await t.repos.settings.get('anthropic.api_key')).toBeUndefined()
        expect((await t.app.aiConnection.execute()).unwrap()).toEqual(r)
    })

    it('needs a model for providers without a default, and a plausible key', async () => {
        const t = createTestApplication()
        const noModel = await t.app.saveAiApiKey.execute({
            provider: 'openai',
            apiKey: 'sk-test-12345',
        })
        expect(!noModel.ok && noModel.error.code).toBe('ai.model_required')
        const badKey = await t.app.saveAiApiKey.execute({
            provider: 'gemini',
            apiKey: 'a b',
            model: 'gemini-x',
        })
        expect(!badKey.ok && badKey.error.code).toBe('ai.key_invalid')
        const badModel = await t.app.saveAiApiKey.execute({
            provider: 'gemini',
            apiKey: 'AIza-12345678',
            model: 'a b',
        })
        expect(badModel.ok).toBe(false)
        const unknown = await t.app.saveAiApiKey.execute({
            provider: 'nope' as never,
            apiKey: 'AIza-12345678',
        })
        expect(!unknown.ok && unknown.error.code).toBe('ai.provider')
        const ok = await t.app.saveAiApiKey.execute({
            provider: 'gemini',
            apiKey: 'AIza-12345678',
            model: 'gemini-x',
        })
        expect(ok.ok).toBe(true)
        expect(t.secrets.values.size).toBe(1)
    })

    it('reports a configured provider whose key is gone as not connected', async () => {
        const t = createTestApplication()
        expect((await t.app.aiConnection.execute()).unwrap()).toEqual({
            connected: false,
        })
        await t.repos.settings.set(SettingKeys.aiProvider, 'openai')
        expect((await t.app.aiConnection.execute()).unwrap()).toEqual({
            provider: 'openai',
            connected: false,
        })
    })

    it('disconnect removes every stored key and the AI settings', async () => {
        const t = createTestApplication()
        await t.app.saveAiApiKey.execute({
            provider: 'anthropic',
            apiKey: 'sk-ant-test-key',
        })
        await t.secrets.set(OPENROUTER_SECRET_KEY, 'or-key')
        expect((await t.app.disconnectAi.execute()).unwrap()).toEqual({
            connected: false,
        })
        expect(t.secrets.values.size).toBe(0)
        expect(
            await t.repos.settings.get(SettingKeys.aiProvider)
        ).toBeUndefined()
        expect(await t.repos.settings.get(SettingKeys.aiModel)).toBeUndefined()
    })

    it('connects OpenRouter with PKCE: no key is ever typed', async () => {
        const t = createTestApplication()
        const requests: HttpRequest[] = []
        let status = 200
        const auth = new OpenRouterAuth(
            {
                http: {
                    request: async (request) => {
                        requests.push(request)
                        return {
                            status,
                            headers: {},
                            text: JSON.stringify({ key: 'sk-or-123' }),
                        }
                    },
                },
                secrets: t.secrets,
                pkce: new Pkce(
                    { bytes: (n) => new Uint8Array(n).fill(7) },
                    { digest: async () => new Uint8Array(32).fill(3) }
                ),
            },
            { callbackUrl: 'yo://openrouter-callback' }
        )
        const connect = new ConnectOpenRouter({
            uow: t.uow,
            repos: t.repos,
            secrets: t.secrets,
            auth,
        })
        const started = (await connect.start()).unwrap()
        expect(started.authorizeUrl).toContain('code_challenge_method=S256')
        const noModel = await connect.complete({
            code: 'c',
            state: started.state,
            model: '',
        })
        expect(!noModel.ok && noModel.error.code).toBe('ai.model_required')
        const done = (
            await connect.complete({
                code: 'abc',
                state: started.state,
                model: 'anthropic/claude-opus-5-5',
            })
        ).unwrap()
        expect(done).toEqual({
            provider: 'openrouter',
            model: 'anthropic/claude-opus-5-5',
            connected: true,
        })
        expect(t.secrets.values.get(OPENROUTER_SECRET_KEY)).toBe('sk-or-123')
        expect(requests).toHaveLength(1)
        // A second completion has no pending sign-in.
        status = 403
        const again = await connect.complete({ code: 'abc', model: 'x/y' })
        expect(!again.ok && again.error.code).toBe(
            'openrouter_auth.no_pending_sign_in'
        )
    })
})
