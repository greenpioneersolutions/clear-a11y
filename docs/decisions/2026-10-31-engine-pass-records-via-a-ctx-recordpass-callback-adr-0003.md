<!-- From wave 7a (engine hardening) -->
<!-- From wave 7a (engine hardening) -->

## 2026-10-31: Engine pass records via a ctx.recordPass callback (ADR 0003)

- **Decision:** Engines report verified passes through an optional `PageContext.recordPass({ ruleId, wcag, selector, evidence? })` (browser). The runner binds it per engine run, stamps engine, URL, state and viewport (`PassRecord`, core), and after the per-state dedupe calls core's `resolveWithPasses`: a `needs-review` finding is dropped when a different, deterministic engine (not `ai-*`/`persona-*`) recorded a pass with the same selector, URL, state and viewport and an overlapping SC. `violation` and `likely` are never dropped. Dropped findings go to the new optional `ScanResult.resolved` (`{ finding, resolvedBy }`) and `summary.resolved`; `schemaVersion` stays 1.
- **Why:** Closes the S04 request. A callback is additive (no engine or caller changes), and the runner, not the engine, decides attribution, so an engine cannot speak for another and AI passes can be ignored reliably. Keeping the full dropped finding plus the measurement makes every resolution auditable.
- **Alternatives:** `run()` returning `Finding[] | { findings, passes }` (every caller handles a union, attribution by the engine); passes as a finding tier (leaks into SARIF, CI thresholds and every reporter); a runner special case for axe contrast (hidden contract). See ADR 0003.
