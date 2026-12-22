## 2026-10-31: API keys are never stored (env var names only); no safeStorage

- **Decision:** Settings hold provider, model, base URL and the **name** of the environment variable with the key (`apiKeyEnv`); keys are read from the environment at scan time by `@clear-a11y/ai`. The UI shows only whether each relevant variable is set. Messages are scrubbed of key values. The slice's `safeStorage` key entry was not built.
- **Why:** The coordinator's task says keys are never stored by the app, which matches docs/providers.md ("Keys come from the environment only") and the CLI/server. Storing secrets would add an encrypted-at-rest code path, a renderer input for secrets and a second policy to document.
- **Alternatives:** `safeStorage` (slice text): rejected for the reasons above; it can be proposed later as an RFC if users ask for it.
