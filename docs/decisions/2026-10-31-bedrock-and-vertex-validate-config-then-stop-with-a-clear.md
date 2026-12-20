## 2026-10-31: Bedrock and Vertex validate config, then stop with a clear error

- **Decision:** `bedrock` checks `ai.region` and `ai.model`, `vertex` checks `ai.project`, `ai.region` and `ai.model`; both then throw `AiConfigError` ("not yet implemented: needs AWS SigV4 / Google auth (ADC); use anthropic, openai, azure or ollama").
- **Why:** Both need request signing or credential chains that the fetch adapters don't do, and the brief accepted this. Throwing at scanner creation (fail fast) beats silently skipping AI judging the user asked for.
- **Plan:** Implement with `@anthropic-ai/bedrock-sdk` / `@anthropic-ai/vertex-sdk` (lazy-imported, catalog entries) or a SigV4 signer, behind the same `AiProvider` interface.
