## 2026-10-31: Deferred: engines reporting verified passes

- **Decision:** Deferred to wave 7. S04 asked for a way for engines to report passes (`PassRecord`) so the runner can drop axe `color-contrast` needs-review where real-pixel contrast verified a pass.
- **Why:** It changes the engine contract (needs an ADR) and only affects needs-review noise (6 items on correct pages), not violation precision.
