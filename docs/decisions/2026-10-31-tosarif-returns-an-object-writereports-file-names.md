## 2026-10-31: toSarif returns an object; writeReports file names

- **Decision:** `toSarif(result, opts): SarifLog` returns the object, `sarifToString(log)` serialises it. `writeReports` writes `report.json`, `report.sarif` and `report.html` (the slice text said `findings.json`/`findings.sarif`; the existing S01 code and the coordinator brief use `report.*`). Unknown formats throw (`parseFormats`), so `--format pdf` is a usage error instead of being silently ignored.
- **Why:** Objects are easier to test and post-process; the file names keep S01 behavior stable.
- **Alternatives:** Returning a string from `toSarif` like `toJson` does.
