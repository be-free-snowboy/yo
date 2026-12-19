import { describe, expect, it } from 'vitest'
import { SecretKeyPolicy } from '../secret-key-policy'

describe('SecretKeyPolicy', () => {
    const policy = new SecretKeyPolicy()

    it.each([
        'secret.openai',
        'SECRET.anything',
        'ai.apiKey',
        'ai.api_key',
        'OPENAI-API-KEY',
        'refreshToken',
        'oauth.access_token',
        'user.password',
        'clientSecret',
    ])('treats %s as secret', (key) => {
        expect(policy.isSecret(key)).toBe(true)
    })

    it.each(['ai.provider', 'policy.overrides', 'voice.enabled', 'locale'])(
        'treats %s as ordinary',
        (key) => {
            expect(policy.isSecret(key)).toBe(false)
        }
    )

    it('errs on the side of caution for look-alike words', () => {
        expect(policy.isSecret('secretary')).toBe(true)
    })
})
