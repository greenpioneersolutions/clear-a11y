## 2026-10-31: Token-efficient results

- **Decision:** `scan_*` returns counts and the top 20 findings (violations first); `get_findings` pages (default 25, max 100) with filters and a `detail` flag for evidence; text fields are truncated (message 400, name 120, snippet 240, accessibility tree 400 characters); long focus paths are windowed to 20 stops around the first backward stop; screenshots are absolute file paths, never inlined images. `get_report` inlines markdown/JSON/SARIF up to 20,000 characters, otherwise returns the path plus a 2,000-character preview; HTML is always a path.
- **Why:** Agents have limited context; full reports stay on disk for people and tools.
- **Alternatives:** Returning whole reports (floods the context), MCP image content for screenshots (expensive; the agent can open the file when it needs to).
