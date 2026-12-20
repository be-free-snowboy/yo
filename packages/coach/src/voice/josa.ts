/**
 * Korean particles that depend on the final sound of the word before them, so an
 * exercise name reads naturally in any sentence ("스쿼트는", "스텝업은", "스텝업으로").
 * Words that do not end in a Hangul syllable are treated by their last digit's reading,
 * else as ending in a vowel.
 */
export type Josa = '은/는' | '이/가' | '을/를' | '으로/로' | '과/와'

const DIGIT_HAS_FINAL = [
    true,
    true,
    false,
    true,
    false,
    false,
    true,
    true,
    true,
    false,
] // 영 일 이 삼 사 오 육 칠 팔 구
const DIGIT_ENDS_RIEUL = [
    false,
    true,
    false,
    false,
    false,
    false,
    false,
    true,
    true,
    false,
]

export function josa(word: string, pair: Josa): string {
    const [withFinal, withoutFinal] = pair.split('/') as [string, string]
    const last = word.trim().at(-1) ?? ''
    const code = last.charCodeAt(0) - 0xac00
    let hasFinal = false
    let rieul = false
    if (code >= 0 && code <= 11_171) {
        const final = code % 28
        hasFinal = final !== 0
        rieul = final === 8
    } else if (/\d/.test(last)) {
        const d = Number(last)
        hasFinal = DIGIT_HAS_FINAL[d] as boolean
        rieul = DIGIT_ENDS_RIEUL[d] as boolean
    }
    // "으로" is used after a final consonant except ㄹ ("서울로", "스텝업으로").
    const useFirst = pair === '으로/로' ? hasFinal && !rieul : hasFinal
    return word + (useFirst ? withFinal : withoutFinal)
}
