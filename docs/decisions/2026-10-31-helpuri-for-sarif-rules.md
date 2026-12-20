## 2026-10-31: helpUri for SARIF rules

- **Decision:** `helpUri` is the first http(s) URL found in the rule's `fix` (axe-core findings carry a Deque link there), otherwise the W3C Understanding URL of the rule's first known SC, otherwise `docs/rules/<ruleId>.md` on GitHub.
- **Why:** Follows the coordinator brief; Understanding docs are authoritative and always resolvable from `getSuccessCriterion`.
- **Alternatives:** Always link our own `docs/rules` page (the slice's plan). Better once the docs site exists (S15); switch then.
