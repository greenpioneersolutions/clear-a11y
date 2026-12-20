## 2026-10-31: Cross-slice fixes at the S05 merge

- **Decision:** Fixed three correct-pattern / barrier fixtures from other slices that the new AT engine and the visual engine flagged as real issues: `keyboard/click-not-focusable-ok.html` status text gets `role="status"`, `states/error-not-in-text-ok.html` moves focus to the first invalid field, and the `at/status-message-not-announced*` textareas are capped at the viewport width (reflow). Benchmark default concurrency raised to 4 (120 fixture pages; a full run takes about 5 minutes).
- **Why:** Correct-pattern pages must be correct under every engine; barrier pages hold only their seeded barrier.
- **Alternatives:** Relaxing the AT rules; rejected because both were real 4.1.3 gaps.
