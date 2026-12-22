## 2026-10-31: engine-static rewrites axe selectors to the shared convention

- **Decision:** Plain axe targets that resolve to exactly one element are rewritten to `window.__clearA11y.selector(el)`; shadow-root/frame targets and ambiguous selectors keep axe's form. The axe selector is kept in `evidence.data.axeSelector` when it differs. Finding ids change for those findings (the id hashes the selector).
- **Why:** Pass records match by selector string, and axe's `p:nth-child(3)` never equals engine-visual's `body > main > p:nth-of-type(2)` for the same element. ADR 0001 Amendment 1 already says every engine uses the shared helper; static was the exception, which also hurt cross-engine dedupe. No benchmark selector changed (expected selectors are mostly `#id`, which both produce).
- **Alternatives:** Matching by element identity in a live page in the runner (pages would have to stay open after engines finish); alias selectors on findings (schema change).
