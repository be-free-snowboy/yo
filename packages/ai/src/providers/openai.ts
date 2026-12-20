import type { HttpRequest } from '../ports'
import {
    HttpLlmClient,
    type ExtractedAnswer,
    type HttpLlmClientDeps,
    type HttpLlmClientOptions,
} from '../llm/http-llm-client'
import { Json } from '../llm/json-text'
import type { LlmRequest } from '../llm/llm-client'

export const OPENAI_SECRET_KEY = 'openai.api_key'
const ENDPOINT = 'https://api.openai.com/v1/responses'

/**
 * OpenAI Responses API with Structured Outputs.
 *
 * Checked against (2026-12-19):
 * - https://developers.openai.com/api/docs/guides/structured-outputs — `POST /v1/responses`,
 *   `Authorization: Bearer`, `text.format = {type: 'json_schema', name, schema, strict}`,
 *   answer in `output[type=message].content[type=output_text].text`, refusals as a
 *   `refusal` content part, truncation as `status: 'incomplete'` +
 *   `incomplete_details.reason: 'max_output_tokens'`.
 * - https://developers.openai.com/api/reference/resources/responses/methods/create —
 *   `ResponseFormatTextJSONSchemaConfig {name, schema, type, strict}`, `model` in the
 *   response.
 * `store: false` keeps the health-adjacent summary out of OpenAI's stored responses; the
 * field's default could not be confirmed on the reference page (see the phase report).
 * No default model: the user picks one in settings.
 */
export class OpenAiLlmClient extends HttpLlmClient {
    readonly provider = 'openai'

    constructor(deps: HttpLlmClientDeps, options: HttpLlmClientOptions) {
        super(deps, options, OPENAI_SECRET_KEY)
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
                instructions: request.system,
                input: request.user,
                max_output_tokens: request.maxTokens,
                store: false,
                text: {
                    format: {
                        type: 'json_schema',
                        name: request.schemaName,
                        schema: request.schema,
                        strict: true,
                    },
                },
            }),
            timeoutMs: this.timeoutMs,
        }
    }

    protected extract(body: unknown): ExtractedAnswer {
        if (!Json.isObject(body)) return { ok: false, kind: 'invalid_response' }
        if (body['status'] === 'incomplete') {
            const details = body['incomplete_details']
            const reason = Json.isObject(details)
                ? details['reason']
                : undefined
            return {
                ok: false,
                kind:
                    reason === 'content_filter'
                        ? 'refused'
                        : 'invalid_response',
            }
        }
        let text = ''
        for (const item of Json.array(body['output'])) {
            if (!Json.isObject(item) || item['type'] !== 'message') continue
            for (const part of Json.array(item['content'])) {
                if (!Json.isObject(part)) continue
                if (part['type'] === 'refusal')
                    return { ok: false, kind: 'refused' }
                if (part['type'] === 'output_text')
                    text += Json.string(part['text']) ?? ''
            }
        }
        if (text.length === 0) return { ok: false, kind: 'invalid_response' }
        return {
            ok: true,
            text,
            model: Json.string(body['model']) ?? this.model,
        }
    }
}
