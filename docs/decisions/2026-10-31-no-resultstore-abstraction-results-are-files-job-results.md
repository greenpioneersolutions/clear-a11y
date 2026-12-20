## 2026-10-31: No ResultStore abstraction; results are files, job results are summaries

- **Decision:** The slice sketched a `ResultStore` in the queue package. Instead, a job's `result` is a small `ScanJobResult` (`resultRef`, `summary`, page/error counts) and the server stores the full `ScanResult` at `DATA_DIR/scans/<id>/report.json`, next to the screenshot crops the scan writes to `artifacts/` (which the HTML report embeds).
- **Why:** Screenshots are files anyway, so results need a directory per scan; a second storage interface (SQLite blob vs Redis vs file) adds code without a user. With BullMQ and several servers, `DATA_DIR` must be a shared volume (documented).
- **Alternatives:** Results table in SQLite (screenshots would still need files); results in Redis (memory pressure for large scans).
