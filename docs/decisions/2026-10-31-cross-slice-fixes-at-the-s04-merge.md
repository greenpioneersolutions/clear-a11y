## 2026-10-31: Cross-slice fixes at the S04 merge

- **Decision:** (1) Fixtures from S02/S04 that overflowed at 320 CSS px were fixed (nav lists wrap, two-column forms stack, tooltips capped at the viewport) so each fixture holds only its seeded barrier. (2) `keyboard/skip-link-broken` no longer reports when nothing focusable exists in or after the target (the check can't be verified there). (3) The visual probe treats content outside an open modal, and anything under `[inert]`, as not rendered.
- **Why:** After merging, each engine ran on the other slices' fixtures and on states opened by S03: violation precision fell to 65%. All three were real defects (fixture hygiene, an unverifiable check reported as a failure, measuring inert content behind a modal backdrop).
- **Alternatives:** Suppressing `visual/reflow-horizontal-scroll` in non-default states; rejected because an opened state that breaks reflow is a real barrier.
