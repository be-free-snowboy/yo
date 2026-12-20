import { Result } from '@yo/domain'

const ALPHABET =
    'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
const LOOKUP = new Map([...ALPHABET].map((char, index) => [char, index]))

/**
 * Standard base64 (RFC 4648 §4, padded). Implemented here because neither `Buffer`
 * nor `atob`/`btoa` can be assumed on every JavaScript engine Yo runs on, and a backup
 * must decode identically everywhere for a decade.
 */
export const Base64 = {
    encode(bytes: Uint8Array): string {
        let out = ''
        for (let i = 0; i < bytes.length; i += 3) {
            const a = bytes[i] as number
            const b = bytes[i + 1]
            const c = bytes[i + 2]
            const triple = (a << 16) | ((b ?? 0) << 8) | (c ?? 0)
            out += ALPHABET[(triple >> 18) & 63]
            out += ALPHABET[(triple >> 12) & 63]
            out += b === undefined ? '=' : ALPHABET[(triple >> 6) & 63]
            out += c === undefined ? '=' : ALPHABET[triple & 63]
        }
        return out
    },

    decode(text: string): Result<Uint8Array, string> {
        if (text.length % 4 !== 0)
            return Result.err('base64 length must be a multiple of 4')
        const padding = text.endsWith('==') ? 2 : text.endsWith('=') ? 1 : 0
        const bytes = new Uint8Array((text.length / 4) * 3 - padding)
        let offset = 0
        for (let i = 0; i < text.length; i += 4) {
            let triple = 0
            for (let j = 0; j < 4; j++) {
                const char = text[i + j] as string
                const isPad = char === '=' && i + 4 === text.length
                const value = isPad ? 0 : LOOKUP.get(char)
                if (value === undefined || (isPad && j < 4 - padding))
                    return Result.err(`invalid base64 character at ${i + j}`)
                triple = (triple << 6) | value
            }
            for (let k = 0; k < 3 && offset < bytes.length; k++)
                bytes[offset++] = (triple >> (16 - 8 * k)) & 255
        }
        return Result.ok(bytes)
    },
} as const
