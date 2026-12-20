## 2026-10-31: Runtime DOM types per project

- **Decision:** `lib: ["es2023", "dom", "dom.iterable"]` is set in projects that run code inside the page (browser, crawler, engines, runner, test-utils, cli), not in `tsconfig.base.json`.
- **Why:** Keeps `core` and other Node-only code from accidentally using DOM globals.
