/** Limits for model-written text (Korean sentences shown in the weekly review). */
export const TEXT_LIMITS = Object.freeze({
    /** Same bound as a goal version's reason (`SET_PIECE_LIMITS.reasonMax`). */
    reason: 120,
    feedbackSentence: 160,
})

// Control and format characters (incl. zero-width and bidi overrides) except plain spaces.
const CONTROL = /[\p{Cc}\p{Cf}\u2028\u2029]/gu
const URL_LIKE = new RegExp(
    [
        String.raw`\b[a-z][a-z0-9+.-]*:\/\/\S+`, // scheme://…
        String.raw`\bwww\.\S+`,
        String.raw`\b[\w-]+(?:\.[\w-]+)*\.(?:com|net|org|io|ai|app|dev|co|kr|me|ly|link|xyz|info|biz)\b\S*`,
        String.raw`\b(?:mailto|tel|javascript|data):\S+`,
    ].join('|'),
    'giu'
)
const MARKUP = /[<>`*_#[\]{}|\\]/g

export interface CleanedText {
    readonly text: string
    /** Something was removed or shortened. */
    readonly altered: boolean
}

/**
 * Makes one model-written sentence safe to show: removes control/format characters,
 * URLs and Markdown/HTML markup, collapses whitespace, and cuts it to `max` characters
 * (code points, so Hangul is never split mid-character).
 */
export function cleanSentence(raw: string, max: number): CleanedText {
    const text = raw
        .replace(CONTROL, ' ')
        .replace(URL_LIKE, ' ')
        .replace(MARKUP, '')
        .replace(/\s+/g, ' ')
        .replace(/\s+([.,!?])/g, '$1')
        .trim()
    const chars = Array.from(text)
    const cut =
        chars.length > max
            ? `${chars
                  .slice(0, max - 1)
                  .join('')
                  .trimEnd()}…`
            : text
    return { text: cut, altered: cut !== raw.replace(/\s+/g, ' ').trim() }
}
