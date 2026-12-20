## 2026-10-31: Runner gains onProgress and signal

- **Decision:** `ScanOptions` in `@clear-a11y/runner` gets optional `onProgress({ done, total, url? })` (before each page and at the end; observer errors ignored) and `signal` (checked before each page; `scan` rejects when aborted). Covered by a runner integration test.
- **Why:** The server reports per-page progress and stops cancelled scans between pages. Runner is not core, so this is in scope for the slice.
- **Alternatives:** Progress only per job (no feedback for long scans).
