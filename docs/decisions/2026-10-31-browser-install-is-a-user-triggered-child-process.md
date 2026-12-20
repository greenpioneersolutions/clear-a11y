## 2026-10-31: Browser install is a user-triggered child process

- **Decision:** "Install browser" runs `<playwright>/cli.js install chromium` with `process.execPath` and `ELECTRON_RUN_AS_NODE=1`, parsing its progress lines. Offline errors become a plain message pointing at "Use an existing browser folder", which stores a Playwright browsers folder in settings; `main.ts` sets `PLAYWRIGHT_BROWSERS_PATH` from it before Playwright loads (Playwright reads it at load), so it applies after a restart.
- **Why:** The Playwright CLI is a public interface; its registry internals are not exported. Tests inject a stub installer; nothing downloads in tests.
- **Alternatives:** Importing `playwright-core/lib/server/registry` (not in the package's exports map).
