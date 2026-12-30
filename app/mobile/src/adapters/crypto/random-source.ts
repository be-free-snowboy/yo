import type { RandomSource, Sha256 } from '@yo/ai'
import { CryptoDigestAlgorithm, digest, getRandomBytes } from 'expo-crypto'

/**
 * Cryptographically secure randomness from the OS (expo-crypto): PKCE verifiers, OAuth
 * state and UUID v7 ids. Hermes has no `crypto.getRandomValues` of its own.
 */
export class ExpoRandomSource implements RandomSource {
    bytes(length: number): Uint8Array {
        return getRandomBytes(length)
    }
}

/** SHA-256 for the PKCE S256 challenge (OpenRouter sign-in). */
export class ExpoSha256 implements Sha256 {
    async digest(bytes: Uint8Array): Promise<Uint8Array> {
        const copy = new Uint8Array(bytes)
        return new Uint8Array(
            await digest(CryptoDigestAlgorithm.SHA256, copy.buffer)
        )
    }
}
