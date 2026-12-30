const ALPHABET =
    'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'

/** RFC 4648 §5 base64url without padding (as PKCE requires, RFC 7636 §3). */
export function base64url(bytes: Uint8Array): string {
    let out = ''
    for (let i = 0; i < bytes.length; i += 3) {
        const a = bytes[i] ?? 0
        const b = bytes[i + 1] ?? 0
        const c = bytes[i + 2] ?? 0
        const n = (a << 16) | (b << 8) | c
        const chars = i + 2 < bytes.length ? 4 : i + 1 < bytes.length ? 3 : 2
        for (let k = 0; k < chars; k += 1)
            out += ALPHABET[(n >> (18 - 6 * k)) & 63]
    }
    return out
}

/** Bytes of an ASCII string (PKCE verifiers are ASCII by construction). */
export function asciiBytes(text: string): Uint8Array {
    const out = new Uint8Array(text.length)
    for (let i = 0; i < text.length; i += 1) out[i] = text.charCodeAt(i) & 0x7f
    return out
}
