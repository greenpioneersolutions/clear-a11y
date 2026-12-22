## 2026-12-04: Review sessions are JSON files, one folder per session

- **Decision:** `<out>/review/<session id>/session.json`, written atomically after every action, next to `calibration.json`, `audit.json` and `audit.html`.
- **Why:** The CLI has no database, and testers move sessions between machines or attach them to tickets. JSON is easy to inspect and diff. The desktop app keeps its SQLite calibration store.
- **Alternatives:** SQLite in the CLI (one more moving part, harder to hand over).
