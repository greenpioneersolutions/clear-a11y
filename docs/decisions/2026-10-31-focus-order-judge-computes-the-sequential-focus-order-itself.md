## 2026-10-31: Focus-order judge computes the sequential focus order itself

- **Decision:** `ai/focus-order` derives the sequential focus order from the DOM (positive tabindex ascending, then DOM order; visible focusable elements only), read-only, capped at 40 stops. It asks the model only when the path is non-linear (a backward move in reading order, or two or more column switches). The finding carries the path as `evidence.focusPath`.
- **Why:** Engines can't import engine-keyboard, and engine-keyboard is a mutating engine that runs after read-only ones, so its findings aren't available to a read-only engine on the same page. Pressing Tab would make the AI engine mutating.
- **Alternatives:** A runner `runJudges` step after all deterministic engines, passing prior findings (the slice text). Deferred: it needs an engine-contract change (see below).
