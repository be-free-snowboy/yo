const NATIVE_ONES = [
    '',
    '하나',
    '둘',
    '셋',
    '넷',
    '다섯',
    '여섯',
    '일곱',
    '여덟',
    '아홉',
]
const NATIVE_TENS = [
    '',
    '열',
    '스물',
    '서른',
    '마흔',
    '쉰',
    '예순',
    '일흔',
    '여든',
    '아흔',
]
const SINO_DIGITS = ['', '일', '이', '삼', '사', '오', '육', '칠', '팔', '구']

/**
 * Native Korean counting word (하나, 둘 … 아흔아홉) — how coaches count reps aloud.
 * Falls back to Sino-Korean from 100.
 */
export function nativeKorean(n: number): string {
    if (!Number.isInteger(n) || n < 1) throw new RangeError(`Cannot count ${n}`)
    if (n >= 100) return sinoKorean(n)
    return `${NATIVE_TENS[Math.floor(n / 10)]}${NATIVE_ONES[n % 10]}`
}

/** Sino-Korean number word (일, 이 … 구천구백구십구), as used for seconds and sets. */
export function sinoKorean(n: number): string {
    if (!Number.isInteger(n) || n < 0 || n > 9999)
        throw new RangeError(`Unsupported number ${n}`)
    if (n === 0) return '영'
    const units: [number, string][] = [
        [1000, '천'],
        [100, '백'],
        [10, '십'],
        [1, ''],
    ]
    let rest = n
    let out = ''
    for (const [value, unit] of units) {
        const digit = Math.floor(rest / value)
        rest %= value
        if (digit === 0) continue
        // "일" is dropped before 십/백/천 (십, 백, 천 — not 일십).
        out += (digit === 1 && unit !== '' ? '' : SINO_DIGITS[digit]) + unit
    }
    return out
}
