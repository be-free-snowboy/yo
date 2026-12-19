import { invariant } from '@yo/domain'
import type { RandomSource, Sha256 } from '../ports'
import { asciiBytes, base64url } from './base64url'

/**
 * PKCE (RFC 7636) with the S256 method: the verifier is 32 random bytes in base64url
 * (43 characters, within the 43–128 the RFC allows); the challenge is
 * `base64url(SHA-256(ASCII(verifier)))` without padding.
 */
export class Pkce {
    constructor(
        private readonly random: RandomSource,
        private readonly sha256: Sha256
    ) {}

    createVerifier(): string {
        const bytes = this.random.bytes(32)
        invariant(
            bytes.length === 32,
            'RandomSource must return the requested length'
        )
        return base64url(bytes)
    }

    async challenge(verifier: string): Promise<string> {
        invariant(
            /^[A-Za-z0-9\-._~]{43,128}$/.test(verifier),
            'A PKCE verifier is 43–128 unreserved characters'
        )
        return base64url(await this.sha256.digest(asciiBytes(verifier)))
    }

    /** An opaque random value (OAuth `state`, CSRF guard). */
    createState(): string {
        return base64url(this.random.bytes(16))
    }
}
