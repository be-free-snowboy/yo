import type { HttpRequest, HttpResponse } from '../ports'
import {
    HttpLlmClient,
    type ExtractedAnswer,
    type HttpLlmClientDeps,
    type HttpLlmClientOptions,
} from '../llm/http-llm-client'
import { kindForStatus } from '../llm/http-status'
import { Json } from '../llm/json-text'
import type { LlmErrorKind, LlmRequest } from '../llm/llm-client'

export const GEMINI_SECRET_KEY = 'gemini.api_key'
const BASE = 'https://generativelanguage.googleapis.com/v1beta/models'

/** Finish reasons that mean the answer was withheld by a safety or policy filter. */
const BLOCKED = new Set([
    'SAFETY',
    'RECITATION',
    'BLOCKLIST',
    'PROHIBITED_CONTENT',
    'SPII',
    'LANGUAGE',
])

/**
 * Gemini API `generateContent` with a JSON response schema.
 *
 * Checked against (2026-12-19):
 * - https://ai.google.dev/gemini-api/docs/generate-content/structured-output —
 *   `POST v1beta/models/{model}:generateContent`, header `x-goog-api-key`, schema under
 *   `generationConfig.responseFormat.text = {mimeType: 'APPLICATION_JSON', schema}`
 *   ("set `response_json_schema` (or `responseFormat.text.schema` in REST)"). The page is
 *   labelled "Legacy" next to the newer Interactions API; generateContent was kept because
 *   its request/response shape is documented and stable.
 * - https://ai.google.dev/api/generate-content — top-level `systemInstruction` (Content),
 *   `maxOutputTokens`, `FinishReason` values (`MAX_TOKENS`, `SAFETY`, …),
 *   `promptFeedback.blockReason`.
 * - https://ai.google.dev/api/caching — `Part.thought` marks thinking parts.
 * The key goes in a header, never in the `?key=` query string, so it cannot end up in a
 * URL log. No default model: the docs' example ids change often.
 */
export class GeminiLlmClient extends HttpLlmClient {
    readonly provider = 'gemini'

    constructor(deps: HttpLlmClientDeps, options: HttpLlmClientOptions) {
        super(deps, options, GEMINI_SECRET_KEY)
    }

    protected buildRequest(request: LlmRequest, apiKey: string): HttpRequest {
        return {
            method: 'POST',
            url: `${BASE}/${encodeURIComponent(this.model)}:generateContent`,
            headers: {
                'x-goog-api-key': apiKey,
                'content-type': 'application/json',
            },
            body: JSON.stringify({
                systemInstruction: { parts: [{ text: request.system }] },
                contents: [{ role: 'user', parts: [{ text: request.user }] }],
                generationConfig: {
                    maxOutputTokens: request.maxTokens,
                    responseFormat: {
                        text: {
                            mimeType: 'APPLICATION_JSON',
                            schema: request.schema,
                        },
                    },
                },
            }),
            timeoutMs: this.timeoutMs,
        }
    }

    protected extract(body: unknown): ExtractedAnswer {
        if (!Json.isObject(body)) return { ok: false, kind: 'invalid_response' }
        const feedback = body['promptFeedback']
        if (Json.isObject(feedback) && feedback['blockReason'] !== undefined)
            return { ok: false, kind: 'refused' }
        const candidate = Json.array(body['candidates'])[0]
        if (!Json.isObject(candidate))
            return { ok: false, kind: 'invalid_response' }
        const finish = Json.string(candidate['finishReason'])
        if (finish && BLOCKED.has(finish)) return { ok: false, kind: 'refused' }
        if (finish === 'MAX_TOKENS')
            return { ok: false, kind: 'invalid_response' }
        const content = candidate['content']
        const parts = Json.isObject(content) ? Json.array(content['parts']) : []
        const text = parts
            .filter((p) => Json.isObject(p) && p['thought'] !== true)
            .map((p) =>
                Json.isObject(p) ? (Json.string(p['text']) ?? '') : ''
            )
            .join('')
        if (text.length === 0) return { ok: false, kind: 'invalid_response' }
        return {
            ok: true,
            text,
            model: Json.string(body['modelVersion']) ?? this.model,
        }
    }

    /**
     * Gemini answers an invalid key with 400 `INVALID_ARGUMENT` and an `ErrorInfo` detail
     * whose `reason` is `API_KEY_INVALID`; that is an auth failure, not a bad request.
     */
    protected override classifyFailure(response: HttpResponse): LlmErrorKind {
        if (response.status === 400 && hasApiKeyInvalid(response.text))
            return 'auth'
        return kindForStatus(response.status)
    }
}

function hasApiKeyInvalid(text: string): boolean {
    let body: unknown
    try {
        body = JSON.parse(text) as unknown
    } catch {
        return false
    }
    const error = Json.isObject(body) ? body['error'] : undefined
    if (!Json.isObject(error)) return false
    return Json.array(error['details']).some(
        (d) => Json.isObject(d) && d['reason'] === 'API_KEY_INVALID'
    )
}
