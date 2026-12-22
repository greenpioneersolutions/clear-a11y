## 2026-10-31: No AI in the MCP server

- **Decision:** The server forces `ai.provider: 'none'` and does not offer the `ai` or `personas` engines in `scan_url`. The calling agent judges `needs-review` items; its answers are advice and never change a tier.
- **Why:** AGENTS.md: the MCP server is the "no API key" path, and an AI judge must never produce a violation on its own. Offering AI engines here would send page content to a provider the user didn't configure for this tool.
- **Alternatives:** Reading a Clear A11Y config file with an AI provider (can come later behind an explicit env var).
