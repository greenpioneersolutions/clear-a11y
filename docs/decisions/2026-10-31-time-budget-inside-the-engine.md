## 2026-10-31: Time budget inside the engine

- **Decision:** The engine plans to use at most 80% of `config.timeoutMs` (minimum 5s). Contrast, non-text contrast and hover checks stop when the remaining budget is below their per-item cost and log a debug message.
- **Why:** The runner wraps each engine run in `withTimeout(config.timeoutMs)`; a timeout would drop all findings of the run.
