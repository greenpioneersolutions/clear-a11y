<!-- Voice, screen reader and keyboard depth (2026-12, phases A–E) -->

## 2026-12-04: Overlapping rules from different engines are merged into one finding (ADR 0005)

- **Decision:** axe-core 4.14.0 runs `label-content-name-mismatch` by default (tagged `wcag21a`), so `static/label-content-name-mismatch` and `at/label-in-name` both reported the button on `at/label-in-name.html` (and the docs site's search button). The runner now merges findings of rules listed together in `OVERLAPPING_RULES` (`packages/runner/src/dedupe.ts`) when they hit the same page, state, viewport and selector: the most severe tier wins, then confidence; evidence is merged and `evidence.data.alsoReportedBy` names the folded-in rule.
- **Why:** One barrier should be one finding. An explicit table keeps the merge predictable and testable; a generic "same selector and SC" merge would hide distinct barriers.
- **Alternatives:** Turn axe's rule off (loses an ACT-backed `violation` for `--only static` users), or drop `at/label-in-name` (loses form fields named by `aria-label` that differ from their `<label>`, which axe does not check). Both rejected.
