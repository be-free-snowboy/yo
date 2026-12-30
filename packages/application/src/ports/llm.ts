import type { LlmClient } from '@yo/ai'

/** The AI providers the user can connect (spec "AI 연결"). */
export const AI_PROVIDERS = [
    'anthropic',
    'openai',
    'gemini',
    'openrouter',
] as const
export type AiProvider = (typeof AI_PROVIDERS)[number]

export const isAiProvider = (value: string): value is AiProvider =>
    (AI_PROVIDERS as readonly string[]).includes(value)

/**
 * Builds the provider client for a configured provider and model. The client reads its
 * key from the `SecretStore` at call time, so the factory never sees a key.
 */
export interface LlmClientFactory {
    create(provider: AiProvider, model: string | undefined): LlmClient
}
