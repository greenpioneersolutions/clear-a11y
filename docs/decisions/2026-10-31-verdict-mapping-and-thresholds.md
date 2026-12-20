## 2026-10-31: Verdict mapping and thresholds

- **Decision:** Verdict schema `{ verdict: pass | fail | uncertain, confidence 0..1, reason, suggestion? }` (`unsure` accepted as `uncertain`; unknown fields dropped). `fail` ≥ `ai.likelyThreshold` (0.7) → `likely`; lower `fail` → `needs-review`; `uncertain` → `needs-review` unless `ai.reportUncertain: false`; invalid output → `needs-review` ("model output invalid"); `pass` → nothing; request errors → nothing (logged once per page). Confidence of uncertain findings is capped at 0.5.
- **Why:** The brief's threshold (0.7). Reporting uncertain answers as yes/no questions matches the `needs-review` tier's purpose; the option exists for users who prefer silence.
