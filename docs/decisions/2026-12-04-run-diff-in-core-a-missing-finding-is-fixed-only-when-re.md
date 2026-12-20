<!-- Continuous scans (2026-12, phases A–E) -->

## 2026-12-04: Run diff in core; a missing finding is fixed only when re-checked (ADR 0006)

- **Decision:** `diffScans` in `@clear-a11y/core` labels findings `new`, `fixed` or `recurring` by stable id. A baseline finding missing from the current run counts as `fixed` only if the current run scanned the same page, state and viewport without a page error and the finding's engine did not fail there; otherwise it is `unverified`. `clear-a11y diff --fail-on` looks at new findings only.
- **Why:** Watch mode re-scans only changed routes and scheduled crawls can reach fewer pages, so "absent" does not mean "fixed". Protecting trust beats a shorter list.
- **Alternatives:** Treating every missing finding as fixed (false fixes on partial scans); silently ignoring unscanned pages (hides the gap); placing the diff in `runner` (forces Playwright on anything that compares two JSON files).
