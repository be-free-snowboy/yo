# @yo/ai

Optional AI week planning: context, providers, schema validation and sanitization.
The rule engine (`@yo/coach`) always produces a complete plan; the model may only place
its exercises on available days and word the reasons and weekly feedback.

- `PlanningContextBuilder` — aggregates-only JSON with opaque exercise refs.
- `AI_PLAN_SCHEMA` / `AiPlan` — the only answer shape a provider may return.
- `AiPlanSanitizer` — enforces the rule engine's authority and reports violations.
- `AiPlanningService` — context → model → sanitizer, silent fallback to the rules.
- `AnthropicLlmClient` (official SDK, injected `fetch`), `OpenAiLlmClient`,
  `GeminiLlmClient`, `OpenRouterLlmClient` (over `HttpClient` + `RetryPolicy`).
- `OpenRouterAuth` + `Pkce` — "connect OpenRouter" by OAuth PKCE (S256).

The package is pure: HTTP, secrets, time, randomness, sleeping and hashing arrive
through the ports in `src/ports`.

See [Yo Architecture §8](../../docs/architecture/YO_ARCHITECTURE.md) and
[ADR 0009](../../docs/adr/0009-anthropic-official-sdk.md).
