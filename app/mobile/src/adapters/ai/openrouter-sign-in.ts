import {
    OpenRouterAuth,
    Pkce,
    type HttpClient,
    type RandomSource,
    type SecretStore,
    type Sha256,
} from '@yo/ai'

/** Deep link OpenRouter returns to after sign-in (app.json `scheme: "yo"`). */
export const OPENROUTER_CALLBACK_URL = 'yo://openrouter-callback'

/** OpenRouter OAuth PKCE (S256) with the device's random source and SHA-256 (§8). */
export function createOpenRouterAuth(deps: {
    readonly http: HttpClient
    readonly secrets: SecretStore
    readonly random: RandomSource
    readonly sha256: Sha256
}): OpenRouterAuth {
    return new OpenRouterAuth(
        {
            http: deps.http,
            secrets: deps.secrets,
            pkce: new Pkce(deps.random, deps.sha256),
        },
        { callbackUrl: OPENROUTER_CALLBACK_URL }
    )
}
