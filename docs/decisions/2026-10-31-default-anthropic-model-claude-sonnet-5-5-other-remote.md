## 2026-10-31: Default Anthropic model `claude-sonnet-5-5`; other remote providers need `ai.model`

- **Decision:** `anthropic` defaults to `claude-sonnet-5-5` (overridable with `ai.model`); `openai`, `azure` and `ollama` refuse to start without `ai.model`.
- **Why:** The coordinator brief set the Anthropic default. For the others there is no model id we can choose responsibly on the user's behalf.
- **Alternatives:** Require `ai.model` everywhere (the slice text). Kept for the non-Anthropic providers.
