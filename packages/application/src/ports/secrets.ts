/**
 * OS secure storage (Keychain / Keystore). Re-exported from `@yo/ai` so the AI
 * providers and the application share one port; keys never reach settings or backups
 * (Yo invariant 1).
 */
export type { SecretStore } from '@yo/ai'
