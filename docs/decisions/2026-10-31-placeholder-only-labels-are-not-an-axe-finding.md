## 2026-10-31: Placeholder-only labels are not an axe finding

- **Decision:** `fixtures/static/form-missing-label` expects a 3.3.2 issue owned by the `at` layer, not `static`.
- **Why:** axe-core counts `placeholder` as an accessible name, so it passes the field. Human auditors log it (label disappears on input). A deterministic AT-layer check should catch it.
- **Alternatives:** Treat it as out of scope; rejected because the benchmark measures what humans log.
