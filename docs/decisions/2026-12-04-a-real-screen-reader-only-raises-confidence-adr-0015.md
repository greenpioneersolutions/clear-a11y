## 2026-12-04: A real screen reader only raises confidence (ADR 0015)

- **Decision:** With `at.guidepup` on, engine-at reads the page with VoiceOver or NVDA through Guidepup and `confirmFindings` raises the confidence of virtual-screen-reader findings whose words the real reader says in the same order, adding `evidence.data.confirmedBy`. It never creates, removes or re-tiers a finding. The opt-in `screen-reader.yml` workflow (manual trigger, macOS or Windows) sets up the reader with the `@guidepup/setup` CLI and runs a separate `test-screen-reader` target.
- **Why:** A real reader is the strongest evidence for what a user hears, but its phrasing varies by version and settings, and it needs a desktop session no fork or `ci.yml` run has.
- **Alternatives:** Real-reader findings (phrasing isn't proof); raising tiers (these rules need human judgment); running on every PR (slow, costly, unavailable on forks); the archived `guidepup/setup-action`.
