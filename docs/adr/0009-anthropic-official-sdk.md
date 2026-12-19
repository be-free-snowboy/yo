# ADR 0009 — Anthropic provider through the official SDK

- Status: accepted (amends YO_ARCHITECTURE §8, which had every provider over `HttpClient`)
- Context: the Anthropic API evolves quickly (beta headers, server-side refusal
  fallback, structured-output fields, typed errors, its own retry rules). Hand-rolled HTTP
  would have to track all of it and would duplicate the SDK's retries.
- Decision: `AnthropicLlmClient` uses `@anthropic-ai/sdk`. To keep `@yo/ai` pure, the
  SDK's `fetch` option is injected by the composition root (tests pass a fake), so the
  package never touches a global `fetch`. Errors are mapped from the SDK's typed classes,
  retries are left to the SDK (`maxRetries`), and logging is off. The SDK's browser check
  needs `window.document`, which React Native does not define, so
  `dangerouslyAllowBrowser` is not set. OpenAI, Gemini and OpenRouter stay on the
  `HttpClient` port with `RetryPolicy`.
