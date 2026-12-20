<!-- From slice S12 (queue + server) -->

## 2026-10-31: SQLite queue on node:sqlite; Node >= 22.13

- **Decision:** The SQLite queue uses Node's built-in `node:sqlite` (`DatabaseSync`), imported lazily inside `createSqliteQueue`. Root `engines.node` goes from `>=22.12.0` to `>=22.13.0` (the first 22.x where `node:sqlite` works without `--experimental-sqlite`; 22.x still prints an ExperimentalWarning, Node 24+/26 does not). Verified locally on Node 26.4 (SQLite 3.53): WAL, `UPDATE ... RETURNING`, restart recovery. `@clear-a11y/queue` and the server declare the same `engines`.
- **Why:** No native addon, nothing downloaded at install (better-sqlite3 fetches prebuilt binaries from GitHub, which the offline rule forbids), and nothing to rebuild for Electron.
- **Alternatives:** better-sqlite3 (binary download, Electron rebuilds); sql.js/WASM (whole DB in memory, manual persistence).
- **Open for S14:** confirm the Electron version chosen for desktop ships a Node with `node:sqlite` enabled. If it doesn't, desktop can use `createMemoryQueue` (same interface) until it does; the lazy import means loading `@clear-a11y/queue` never requires `node:sqlite`.
