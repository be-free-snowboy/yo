import type { HttpRequest } from '../ports'
import {
    HttpLlmClient,
    type ExtractedAnswer,
    type HttpLlmClientDeps,
    type HttpLlmClientOptions,
} from '../llm/http-llm-client'
import { Json } from '../llm/json-text'
import type { LlmRequest } from '../llm/llm-client'

/** Where the key obtained by the OAuth PKCE flow is kept. */
export const OPENROUTER_SECRET_KEY = 'openrouter.api_key'
const ENDPOINT = 'https://openrouter.ai/api/v1/chat/completions'

/**
 * OpenRouter Chat Completions with structured outputs.
 *
 * Checked against (2026-12-19):
 * - https://openrouter.ai/docs/guides/features/structured-outputs —
 *   `POST https://openrouter.ai/api/v1/chat/completions`, `Authorization: Bearer`,
 *   `response_format = {type: 'json_schema', json_schema: {name, strict, schema}}`;
 *   support varies per provider endpoint, so `require_parameters` is set.
 * - https://openrouter.ai/docs/guides/routing/provider-selection —
 *   `provider: {require_parameters: true, data_collection: 'deny'}`; `deny` keeps the
 *   request on providers that do not collect user data (the summary is health-adjacent).
 * The answer is read from `choices[0].message` (OpenAI-compatible shape; not shown on the
 * structured-outputs page itself, see the phase report). No default model.
 */
export class OpenRouterLlmClient extends HttpLlmClient {
    readonly provider = 'openrouter'

    constructor(deps: HttpLlmClientDeps, options: HttpLlmClientOptions) {
        super(deps, options, OPENROUTER_SECRET_KEY)
    }

    protected buildRequest(request: LlmRequest, apiKey: string): HttpRequest {
        return {
            method: 'POST',
            url: ENDPOINT,
            headers: {
                authorization: `Bearer ${apiKey}`,
                'content-type': 'application/json',
            },
            body: JSON.stringify({
                model: this.model,
                messages: [
                    { role: 'system', content: request.system },
                    { role: 'user', content: request.user },
                ],
                max_tokens: request.maxTokens,
                response_format: {
                    type: 'json_schema',
                    json_schema: {
                        name: request.schemaName,
                        strict: true,
                        schema: request.schema,
                    },
                },
                provider: { require_parameters: true, data_collection: 'deny' },
            }),
            timeoutMs: this.timeoutMs,
        }
    }

    protected extract(body: unknown): ExtractedAnswer {
        if (!Json.isObject(body)) return { ok: false, kind: 'invalid_response' }
        // A provider failure after routing can arrive as 200 with an `error` object.
        if (body['error'] !== undefined)
            return { ok: false, kind: 'unavailable' }
        const choice = Json.array(body['choices'])[0]
        if (!Json.isObject(choice))
            return { ok: false, kind: 'invalid_response' }
        const finish = choice['finish_reason']
        if (finish === 'content_filter') return { ok: false, kind: 'refused' }
        if (finish === 'length') return { ok: false, kind: 'invalid_response' }
        const message = choice['message']
        if (!Json.isObject(message))
            return { ok: false, kind: 'invalid_response' }
        if (Json.string(message['refusal']))
            return { ok: false, kind: 'refused' }
        const text = Json.string(message['content'])
        if (!text) return { ok: false, kind: 'invalid_response' }
        return {
            ok: true,
            text,
            model: Json.string(body['model']) ?? this.model,
        }
    }
}
