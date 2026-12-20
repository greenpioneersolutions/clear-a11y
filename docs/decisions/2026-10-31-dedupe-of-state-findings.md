## 2026-10-31: Dedupe of state findings

- **Decision:** A finding from a replayed state is dropped when the default state of the same page and viewport has a finding with the same `ruleId` and selector (`dropStateDuplicates` in runner). The existing runner test that returned the same rule and selector in every state now uses a per-state rule id.
- **Why:** Slice requirement; a barrier visible in every state is one issue.
- **Alternatives:** Dedupe by stable id (includes the state, so it never matches).
