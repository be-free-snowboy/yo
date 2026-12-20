/**
 * Recognises settings keys that may hold credentials. Yo keeps API keys and tokens
 * only in the OS secure store (Yo invariant 1); this policy is the defensive second
 * line: such keys are refused by the settings table and never exported to a backup,
 * even if a future change tried to put one there.
 *
 * A key is secret when it starts with `secret.` or, ignoring case and punctuation,
 * contains `apikey`, `token`, `password` or `secret`.
 */
export class SecretKeyPolicy {
    private static readonly MARKERS = ['apikey', 'token', 'password', 'secret']

    isSecret(key: string): boolean {
        const lower = key.toLowerCase()
        if (lower.startsWith('secret.')) return true
        const compact = lower.replace(/[^a-z0-9]/g, '')
        return SecretKeyPolicy.MARKERS.some((marker) =>
            compact.includes(marker)
        )
    }
}
