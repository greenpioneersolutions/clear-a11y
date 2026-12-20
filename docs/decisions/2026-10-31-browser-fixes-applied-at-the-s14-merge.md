## 2026-10-31: Browser fixes applied at the S14 merge

- **Decision:** `gotoAndSettle` forces a real reload (via `about:blank`) when the target URL differs from the current one only by its fragment (`isSameDocument`); `LaunchOptions.executablePath` lets callers use a located Chromium build.
- **Why:** Found while dogfooding the desktop renderer: in hash-routed apps, engines' "fresh page" probes saw leftover state and produced a false `widgets/disclosure-keyboard` finding. Integration test proves leftover state is gone after a same-document reload.
- **Alternatives:** Fixing each engine's probe; the bug is in the shared helper.
