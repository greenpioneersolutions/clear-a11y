<!-- From slice S07 (ai) -->
<!-- From slice S07 (ai: providers + AI judges) -->

## 2026-10-31: Provider adapters use fetch, not vendor SDKs

- **Decision:** `anthropic`, `openai`, `azure` and `ollama` call the providers' HTTP APIs with an injected `fetch` (`createProvider(config.ai, { fetch?, env? })`). No SDK is added to the catalog. Anthropic: `POST /v1/messages`, headers `x-api-key` + `anthropic-version: 2026-10-21`, structured output via `output_config.format` (`json_schema`), optional `ai.effort`. OpenAI/Azure: Chat Completions with `response_format: json_schema` (Azure: `api-key` header, deployment from `ai.model`, `ai.apiVersion` default `2024-10-21`). Ollama: `/api/chat` with the schema as `format`. Retries on 429/5xx (retry-after or 0.5s, 1s, 2s), per-request timeout through `AbortSignal`, malformed JSON and refusals become `AiProviderError`.
- **Why:** The coordinator brief asked for fetch adapters so every request shape is unit-testable with a stubbed fetch, nothing is lazily imported, and the public package stays dependency-light. It also removes a catalog merge conflict with the parallel S06 slice.
- **Alternatives:** Official SDKs, lazy-imported (the slice text). Reasonable later for Bedrock/Vertex, where request signing is the hard part.
