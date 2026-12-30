/**
 * Parses a model's text answer as JSON. Structured output should make this exact, but a
 * few routed models wrap the object in a Markdown code fence; that wrapper is removed.
 */
export function parseJsonText(
    text: string
): { ok: true; value: unknown } | { ok: false } {
    const trimmed = text.trim()
    const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed)
    const body = fenced?.[1] ?? trimmed
    if (body.length === 0) return { ok: false }
    try {
        return { ok: true, value: JSON.parse(body) as unknown }
    } catch {
        return { ok: false }
    }
}

/** Narrowing helpers for provider response bodies (all untrusted JSON). */
export const Json = {
    isObject(value: unknown): value is Record<string, unknown> {
        return (
            typeof value === 'object' && value !== null && !Array.isArray(value)
        )
    },
    array(value: unknown): readonly unknown[] {
        return Array.isArray(value) ? value : []
    },
    string(value: unknown): string | undefined {
        return typeof value === 'string' ? value : undefined
    },
} as const
