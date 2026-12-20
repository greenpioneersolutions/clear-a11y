## 2026-10-31: Contracts added in S01 for parallel slices

- **Decision:** `PageContext.stateMeta` (`kind`, `triggerSelector`, `replay`), `Engine.mutatesPage`, `selectorFor`, `getCdpSession`, `VIEWPORTS` in `@clear-a11y/browser`; loose per-engine config sections (`config.keyboard`, `config.visual`, ...) and the canonical `ScanResult` schema in `@clear-a11y/core`. Amendment recorded in ADR 0001.
- **Why:** Wave 2 engines must not need serial changes to `core` or `browser`.
- **Alternatives:** Strict per-engine schemas in core; would force a core change for every new option.
