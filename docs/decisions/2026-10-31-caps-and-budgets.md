## 2026-10-31: Caps and budgets

- **Decision:** `ai.maxCandidatesPerJudge` 8, `ai.maxCallsPerPage` 40, `ai.maxCallsPerScan` 200, `ai.concurrency` 4, `ai.maxTokens` 2048, `ai.timeoutMs` 60 s, `ai.retries` 2. The engine stops starting requests after `ai.budgetMs` (default 80% of the scan's `timeoutMs`) via an `AbortSignal`. After a 401/403 or a config error the engine is disabled for the rest of the scan. Candidates over the cap that the injection guard flagged still get their deterministic needs-review finding.
- **Why:** The runner wraps each engine run in `withTimeout(config.timeoutMs)` (30 s): a timeout would drop every finding of the run. Most pages have dozens of links; only the most suspicious candidates are sent.
