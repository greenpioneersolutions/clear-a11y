## 2026-10-31: stdout hygiene

- **Decision:** `main.ts` redirects `console.log/info/debug/trace/dir` to stderr before dynamically importing the server and scanner; the logger writes to stderr (`CLEAR_A11Y_LOG_LEVEL`, default `warn`). The stdio integration test fails on any protocol parse error.
- **Why:** stdout is the JSON-RPC channel; one stray log line from a dependency breaks the client.
