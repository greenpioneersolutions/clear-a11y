## 2026-10-31: Inputs differ slightly from the slice text

- **Decision:** Inputs follow the coordinator's task: `base-url` (slice: `url`), `routes` as a JSON route map or JSON file path (slice: newline `routes` + `route-map`), `out-dir` holding `report.sarif`/`report.html` (slice: `sarif-file` + `report-dir`), outputs `sarif-path`/`report-path`. Added `default-targets`, `base-sha`/`head-sha`, `artifact-name`, `comment`/`github-token`, `json-path`, `changed-files`, `scanned-targets`. YAML route maps are not supported (JSON only; no YAML parser dependency). A unit test keeps `action.yml` inputs in sync with the parser.
- **Why:** The task is the more recent instruction; one route map input is simpler than two.
- **Alternatives:** Supporting both naming schemes (more surface, no benefit before 1.0).
