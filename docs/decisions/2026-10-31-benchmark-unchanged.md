## 2026-10-31: Benchmark unchanged

- **Decision:** No detection change in this slice. `pnpm nx run bench:run`: recall 97.0% (65/67), precision of `violation` 100% (63/63), 132 findings (63 violation, 42 likely, 27 needs-review), noise 6 on correct-pattern pages. Identical to the Wave 2 result; only the timestamp changed, so `bench-results/` was not recommitted.
- **Why:** Reporters are derived from findings and do not affect detection.
- **Alternatives:** None.
