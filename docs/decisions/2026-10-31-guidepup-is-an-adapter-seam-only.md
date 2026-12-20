## 2026-10-31: Guidepup is an adapter seam only

- **Decision:** `config.at.guidepup` (default `false`, already in core's config) enables `loadGuidepup()`. It dynamically imports `@guidepup/guidepup` with a computed specifier, only on macOS or Windows. The package is not a dependency. The adapter interface (`ScreenReaderAdapter`) and a pure `confirmWithScreenReader(confidence, confirmed)` helper exist. The engine logs that a reader is available, but doesn't drive it yet. The real-reader test is skipped unless `CLEAR_A11Y_GUIDEPUP=1`.
- **Why:** Screen-reader automation can't run in CI or on Linux, and the slice asks only for an opt-in seam. Findings must stay deterministic.
- **Alternatives:** Wire VoiceOver into every probe now. Rejected: it can't be tested here and would make results machine-dependent.
