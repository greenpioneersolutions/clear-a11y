## 2026-10-31: Providers offered: none (default), anthropic, openai, azure, ollama

- **Decision:** Bedrock and Vertex are left out of the picker (the AI package throws "not yet implemented" for them) and `mock` is test-only. "Test connection" validates the config through `createProvider`, refuses with the variable name when the key is missing (nothing sent), and otherwise sends one 16-token request with no page content, only when the user presses the button.
- **Why:** Offering providers that always fail is confusing; a connection test must not send page data.
