## 2026-10-31: API keys only from the environment; key-like config fields are rejected

- **Decision:** Keys are read from the variable named by `ai.apiKeyEnv` (defaults `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `AZURE_OPENAI_API_KEY`) when the provider is created, kept only in the adapter's closure, never put in error messages. `ai.apiKey`, `ai.key`, `ai.token`, `ai.secret`... are rejected with a message pointing at `ai.apiKeyEnv`. A missing key fails scanner creation with the variable's name. There is no consumer-subscription auth of any kind.
- **Why:** AGENTS.md principle 6 and Security. Users who paste a key into a committed config file are the most likely leak.
